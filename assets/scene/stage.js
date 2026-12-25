// Shared 3D runtime: renderer, scroll position, quality tiers, render loop.
// The page works without this file. index.html decides whether to load it.
import * as THREE from "../vendor/three/three.module.min.js";

export { THREE };
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const x = clamp((v - a) / (b - a)); return x * x * (3 - 2 * x); };
export const lerp = (a, b, t) => a + (b - a) * t;

export function detectTier() {
  const forced = new URLSearchParams(location.search).get("tier");
  if (forced === "low" || forced === "high") return forced;
  const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  return weak || matchMedia("(pointer: coarse)").matches || innerWidth < 760 ? "low" : "high";
}

export function canvasTexture(w, h, draw, { srgb = true, repeat } = {}) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

// A soft studio box, blurred, so metal and paint have something to reflect.
export function studioEnvironment(renderer, colors) {
  const room = new THREE.Scene();
  const add = (color, k, pos, size) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos); room.add(m);
  };
  add(colors.base, 1, [0, 0, 0], [20, 12, 20]);
  add(colors.key, 9, [0, 5.6, 0], [7, 0.2, 7]);
  add(colors.key, 4, [-9.6, 1, 2], [0.2, 5, 3]);
  add(colors.fill, 3, [9.6, 0, -3], [0.2, 6, 5]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.04);
  pmrem.dispose();
  room.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return target.texture;
}

export function imageLoader(renderer, tier) {
  const loader = new THREE.TextureLoader();
  return (name) => new Promise((done) => {
    loader.load(new URL(`../games/${name}${tier === "low" ? "-s" : ""}.webp`, import.meta.url).href, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      renderer.initTexture(t);
      done(t);
    }, undefined, () => done(null));
  });
}

export function theme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/**
 * Runs a scene built by `build(ctx)`, which returns { update(t, dt, time), setTheme(name), pick?(raycaster) }.
 * `t` counts stops: 0 is the opening view, 1 the first work, and so on.
 */
export async function runStage({ stage, canvas, build, fov = 42 }) {
  const tier = detectTier();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 400);
  const view = { shiftX: 0, shiftY: 0, portrait: false, aspect: 1 };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const stops = [...stage.querySelectorAll("[data-stop]")];
  let ratio = Math.min(devicePixelRatio || 1, tier === "low" ? 1.5 : 2);

  const api = await build({ THREE, scene, camera, renderer, tier, view, pointer, count: stops.length });
  api.setTheme(theme());

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = view.aspect = w / h;
    view.portrait = w / h < 0.85;
  }
  // Lens shift: moves the picture sideways without turning the camera, which leaves room for the text.
  function applyLens() {
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -view.shiftX;
    camera.projectionMatrix.elements[9] = -view.shiftY;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  let tops = [];
  function measure() {
    tops = stops.map((s) => s.getBoundingClientRect().top + scrollY);
  }
  function stopAt() {
    const y = scrollY;
    if (y <= tops[0]) return 0;
    for (let i = 0; i < tops.length - 1; i++) if (y < tops[i + 1]) return i + (y - tops[i]) / (tops[i + 1] - tops[i]);
    return tops.length - 1 + Math.min(0.5, (y - tops.at(-1)) / innerHeight / 2);
  }

  resize(); measure();
  let t = stopAt(), last = 0, raf = 0, visible = true, paused = false;
  const stats = { frames: 0, ms: [], tier, ratio: () => ratio, renderer };
  let slow = 0, counted = 0, late = 0, before = 0, settled = false;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const raw = last ? now - last : 16;
    last = now;
    const dt = Math.min(raw / 1000, 0.05);
    const goal = stopAt();
    t = Math.abs(goal - t) > 1.5 ? goal : t + (goal - t) * (1 - Math.exp(-dt * 7));
    pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-dt * 4));
    pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-dt * 4));
    api.update(t, dt, now / 1000);
    applyLens();
    renderer.render(scene, camera);
    stats.frames++; stats.ms.push(raw); if (stats.ms.length > 600) stats.ms.shift();
    // If the device cannot keep up, lower the resolution instead of the frame rate.
    // If fewer pixels do not help, the limit is elsewhere (a 30 or 45 Hz display), so go back.
    // Frames during start-up are ignored, and one slow spell is not enough.
    if (!settled && stats.frames > 60 && raw < 250) { slow += raw; counted++; }
    if (counted === 45) {
      const mean = slow / counted;
      if (before && mean > before.mean * 0.9) { ratio = before.ratio; settled = true; resize(); }
      else if (mean > 24 && ratio > 0.75) { if (++late > 1) { before = { mean, ratio }; ratio = Math.max(0.75, ratio * 0.75); resize(); } }
      else before = late = 0;
      slow = counted = 0;
    }
  }
  const sync = () => {
    const on = visible && !paused && !document.hidden;
    if (on && !raf) { last = 0; raf = requestAnimationFrame(frame); }
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
  };

  new ResizeObserver(() => { resize(); measure(); }).observe(stage);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }).observe(stage);
  document.addEventListener("visibilitychange", sync);
  document.addEventListener("themechange", () => api.setTheme(theme()));
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); stage.dispatchEvent(new Event("scenefail")); });

  const ray = new THREE.Raycaster();
  const at = new THREE.Vector2();
  const pick = (e) => {
    const r = canvas.getBoundingClientRect();
    at.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(at, camera);
    return api.pick?.(ray) ?? null;
  };
  if (matchMedia("(hover: hover)").matches) {
    stage.addEventListener("pointermove", (e) => {
      pointer.x = (e.clientX / innerWidth) * 2 - 1;
      pointer.y = (e.clientY / innerHeight) * 2 - 1;
      canvas.style.cursor = e.target === canvas && pick(e) ? "pointer" : "";
    }, { passive: true });
  }
  canvas.addEventListener("click", (e) => {
    const hit = pick(e);
    if (hit) stage.dispatchEvent(new CustomEvent("scenepick", { detail: hit }));
  });

  api.update(t, 0, 0); applyLens();
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);
  sync();
  const handle = { stats, pause(v) { paused = v; sync(); }, get t() { return t; } };
  stage.scene3d = handle;
  return handle;
}
