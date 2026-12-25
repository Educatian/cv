// Shared 3D runtime: one canvas behind the whole page, driven by scroll and pointer.
// Sections marked [data-view] each name a state of the scene. The canvas shows through them;
// other sections are opaque, and drawing stops while they cover the window.
// The page works without this file. app.js decides whether to load it.
import * as THREE from "../vendor/three/three.module.min.js";

export { THREE };
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const x = clamp((v - a) / (b - a)); return x * x * (3 - 2 * x); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const theme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";

export function detectTier() {
  const forced = new URLSearchParams(location.search).get("tier");
  if (forced === "low" || forced === "high") return forced;
  const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  return weak || matchMedia("(pointer: coarse)").matches || innerWidth < 760 ? "low" : "high";
}

export function canvasTexture(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A soft studio box, blurred, so surfaces have something to reflect.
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

/**
 * `build(ctx)` returns { update({ t, local, dt, time }), setTheme(name), before?(), pick?(raycaster), hover?(hit, event) }.
 * `before` runs after the camera is final and before the frame is drawn, for off-screen passes.
 * `t` counts views: 2.0 rests on the third [data-view], 2.5 is halfway to the fourth.
 * `local[i]` is the position inside view i, from 0 to 1.
 */
export async function runStage({ canvas, build, fov = 40, toneMapping = THREE.ACESFilmicToneMapping }) {
  const tier = detectTier();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = toneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 500);
  const view = { shiftX: 0, shiftY: 0, portrait: false, aspect: 1, w: 1, h: 1 };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0, on: 0, active: false };
  const views = [...document.querySelectorAll("[data-view]")];
  let ratio = Math.min(devicePixelRatio || 1, tier === "low" ? 1.5 : 2);

  const api = await build({ THREE, scene, camera, renderer, tier, view, pointer, views });
  api.setTheme(theme());

  let spans = [];
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = view.aspect = w / h; view.w = w; view.h = h;
    view.portrait = w / h < 0.85;
  }
  function measure() {
    const h = innerHeight / 2;
    spans = views.map((v) => { const r = v.getBoundingClientRect(), top = r.top + scrollY, m = Math.min(h, r.height / 2); return [top + m, top + r.height - m, top, r.height]; });
  }
  // Lens shift: moves the picture sideways without turning the camera, which leaves room for text.
  function applyLens() {
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -view.shiftX;
    camera.projectionMatrix.elements[9] = -view.shiftY;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  function position() {
    const c = scrollY + innerHeight / 2;
    for (let i = 0; i < spans.length; i++) {
      if (c <= spans[i][1]) return c >= spans[i][0] || i === 0 ? i : i - 1 + (c - spans[i - 1][1]) / Math.max(1, spans[i][0] - spans[i - 1][1]);
    }
    return spans.length - 1;
  }
  const locals = () => spans.map(([, , top, h]) => clamp((scrollY + innerHeight - top) / (h + innerHeight)));

  resize(); measure();
  let t = position(), local = locals(), last = 0, raf = 0, paused = false;
  const open = new Set(views.filter((v) => { const r = v.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }));
  const stats = { frames: 0, ms: [], tier, ratio: () => ratio, renderer };
  let slow = 0, counted = 0, late = 0, before = 0, settled = false;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const raw = last ? now - last : 16;
    last = now;
    const dt = Math.min(raw / 1000, 0.05), goal = position(), goals = locals(), ease = 1 - Math.exp(-dt * 7);
    t = Math.abs(goal - t) > 1.5 ? goal : t + (goal - t) * ease;
    local = local.map((v, i) => Math.abs(goals[i] - v) > 0.5 ? goals[i] : v + (goals[i] - v) * ease);
    const soft = 1 - Math.exp(-dt * 4);
    pointer.sx += (pointer.x - pointer.sx) * soft;
    pointer.sy += (pointer.y - pointer.sy) * soft;
    pointer.on += ((pointer.active ? 1 : 0) - pointer.on) * soft;
    api.update({ t, local, dt, time: now / 1000 });
    applyLens();
    api.before?.();
    renderer.render(scene, camera);
    stats.frames++; stats.ms.push(raw); if (stats.ms.length > 600) stats.ms.shift();
    // If the device cannot keep up, lower the resolution instead of the frame rate.
    // If fewer pixels do not help, the limit is elsewhere (a 30 or 45 Hz display), so go back.
    // Start-up and frames held back by the browser (about 10 a second in a background window) are ignored, and one slow spell is not enough.
    if (!settled && stats.frames > 60 && raw < 85) { slow += raw; counted++; }
    if (counted === 45) {
      const mean = slow / counted;
      if (before && mean > before.mean * 0.9) { ratio = before.ratio; settled = true; resize(); }
      else if (mean > 24 && ratio > 0.75) { if (++late > 1) { before = { mean, ratio }; ratio = Math.max(0.75, ratio * 0.75); resize(); } }
      else before = late = 0;
      slow = counted = 0;
    }
  }
  const sync = () => {
    const on = open.size > 0 && !paused && !document.hidden;
    if (on && !raf) { last = 0; raf = requestAnimationFrame(frame); }
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
    canvas.style.visibility = open.size ? "" : "hidden";
  };

  addEventListener("resize", resize);
  new ResizeObserver(measure).observe(document.body);
  const seen = new IntersectionObserver((list) => { list.forEach((e) => e.isIntersecting ? open.add(e.target) : open.delete(e.target)); sync(); }, { rootMargin: "80px" });
  views.forEach((v) => seen.observe(v));
  document.addEventListener("visibilitychange", sync);
  document.addEventListener("themechange", () => api.setTheme(theme()));
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); dispatchEvent(new Event("scenefail")); });

  const ray = new THREE.Raycaster(), at = new THREE.Vector2();
  // The canvas lies behind the page, so a hit counts only where nothing else is under the pointer.
  const bare = (e) => e.target.matches?.("[data-view], [data-clear]");
  const pick = (e) => {
    if (!api.pick || !bare(e)) return null;
    at.set((e.clientX / view.w) * 2 - 1, -(e.clientY / view.h) * 2 + 1);
    ray.setFromCamera(at, camera);
    return api.pick(ray);
  };
  if (matchMedia("(hover: hover)").matches) {
    addEventListener("pointermove", (e) => {
      pointer.x = (e.clientX / innerWidth) * 2 - 1;
      pointer.y = (e.clientY / innerHeight) * 2 - 1;
      pointer.active = true;
      if (raf) api.hover?.(pick(e), e);
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { pointer.active = false; api.hover?.(null); });
  }
  addEventListener("click", (e) => { const hit = pick(e); if (hit) dispatchEvent(new CustomEvent("scenepick", { detail: hit })); });

  api.update({ t, local, dt: 0, time: 0 }); applyLens();
  await renderer.compileAsync(scene, camera);
  api.before?.();
  renderer.render(scene, camera);
  sync();
  const handle = { stats, api, measure, pause(v) { paused = v; sync(); }, get t() { return t; } };
  canvas.scene3d = handle;
  return handle;
}
