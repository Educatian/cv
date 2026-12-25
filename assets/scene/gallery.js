// The personal site: a museum enfilade. One room per game, each with its own wall colour.
import { THREE, runStage, canvasTexture, studioEnvironment, imageLoader, smooth, lerp } from "./stage.js";

const W = 9, H = 5.2, LEN = 12, FIRST = -6, WALL = 0.5, DOOR_W = 2.9, DOOR_H = 3.7;
const ROOMS = [
  { id: "entrance", dark: "#24443c", light: "#dfe4dc" },
  { id: "mecha", dark: "#173f4a", light: "#b9ced0", art: ["mecha-1", "mecha-2", "mecha-3"], object: arm },
  { id: "tide", dark: "#8a4a22", light: "#e6bd8c", art: ["tide-1", "tide-2", "tide-3"], object: wheel },
  { id: "reboot", dark: "#5b1f2b", light: "#d9aaa6", art: ["reboot-1", "reboot-2", "reboot-3"], object: robot },
  { id: "ethobot", dark: "#1f3d6b", light: "#b4c4de", art: ["ethobot-1", "ethobot-2"], object: lighthouse },
];
const MOOD = {
  dark: { fog: "#141d1a", ceiling: "#28312d", panel: "#ffdfb0", panelK: 0.55, trim: "#1a2320", hemi: 1.5, sky: "#c3d3cc", ground: "#8a6038", spot: 95, floor: "#8a5f3d", exposure: 1.0, floorSolid: 0.8 },
  light: { fog: "#eef0ea", ceiling: "#f6f6f1", panel: "#ffffff", panelK: 1.5, trim: "#f4f3ec", hemi: 2.5, sky: "#ffffff", ground: "#d9c4a6", spot: 26, floor: "#c0966a", exposure: 1.0, floorSolid: 0.86 },
};
const zMid = (i) => (i === 0 ? -1 : FIRST - LEN * (i - 1) - LEN / 2);
const sideOf = (i) => (i % 2 ? 1 : -1);

const std = (color, rough = 0.5, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1, r2, h, n = 40) => new THREE.CylinderGeometry(r1, r2, h, n);

function frameGeometry(w, h, b, d) {
  const s = new THREE.Shape().moveTo(-w / 2 - b, -h / 2 - b).lineTo(w / 2 + b, -h / 2 - b).lineTo(w / 2 + b, h / 2 + b).lineTo(-w / 2 - b, h / 2 + b).closePath();
  s.holes.push(new THREE.Path().moveTo(-w / 2, -h / 2).lineTo(-w / 2, h / 2).lineTo(w / 2, h / 2).lineTo(w / 2, -h / 2).closePath());
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.022, bevelThickness: 0.022, bevelSegments: 3 });
}

/* Objects on plinths. Built from primitives, one idea per game. */
function arm() {
  const g = new THREE.Group(), steel = std("#c9d2d4", 0.25, 0.9), dark = std("#1d2426", 0.45, 0.6), orange = std("#e98a2b", 0.4, 0.2);
  const glow = new THREE.MeshBasicMaterial({ color: "#7ff0ea" });
  g.add(mesh(cyl(0.34, 0.38, 0.08), dark, 0, 0.04), mesh(new THREE.TorusGeometry(0.33, 0.012, 8, 60).rotateX(Math.PI / 2), glow, 0, 0.09), mesh(cyl(0.24, 0.3, 0.12), steel, 0, 0.14));
  const shoulder = new THREE.Group(); shoulder.position.y = 0.36; g.add(shoulder);
  const joint = (r) => { const j = new THREE.Group(); j.add(mesh(cyl(r, r, 0.26).rotateX(Math.PI / 2), steel), mesh(cyl(r * 0.62, r * 0.62, 0.29).rotateX(Math.PI / 2), std("#b4622c", 0.3, 0.8))); for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; const f = mesh(box(0.012, r * 0.32, 0.22), steel, Math.cos(a) * r * 1.08, Math.sin(a) * r * 1.08); f.rotation.z = a - Math.PI / 2; j.add(f); } return j; };
  shoulder.add(joint(0.17));
  const upper = mesh(box(0.82, 0.12, 0.08), orange, 0.46, 0); shoulder.add(upper);
  for (let i = 0; i < 4; i++) shoulder.add(mesh(cyl(0.034, 0.034, 0.09, 20).rotateX(Math.PI / 2), dark, 0.26 + i * 0.14, 0));
  const elbow = new THREE.Group(); elbow.position.x = 0.9; shoulder.add(elbow); elbow.add(joint(0.12), mesh(box(0.56, 0.08, 0.06), orange, 0.32, 0));
  const wrist = new THREE.Group(); wrist.position.x = 0.62; elbow.add(wrist);
  wrist.add(mesh(cyl(0.05, 0.05, 0.16), steel), mesh(box(0.16, 0.03, 0.12), dark, 0, -0.1), mesh(box(0.02, 0.12, 0.05), steel, -0.06, -0.17), mesh(box(0.02, 0.12, 0.05), steel, 0.06, -0.17));
  g.userData.tick = (s) => { const a = 0.95 + Math.sin(s * 0.5) * 0.16, b = -1.55 + Math.sin(s * 0.5 + 0.9) * 0.3; shoulder.rotation.z = a; elbow.rotation.z = b; wrist.rotation.z = -a - b; g.rotation.y = 2.5 + Math.sin(s * 0.23) * 0.35; };
  return g;
}
function wheel() {
  const g = new THREE.Group(), w = new THREE.Group(), amber = std("#f0a63a", 0.35, 0.3), steel = std("#dfe3e2", 0.25, 0.95), rubber = std("#17191a", 0.85);
  w.add(mesh(new THREE.TorusGeometry(0.62, 0.045, 14, 72), rubber), mesh(new THREE.TorusGeometry(0.565, 0.026, 12, 72), amber), mesh(cyl(0.06, 0.06, 0.2).rotateX(Math.PI / 2), steel));
  for (let i = 0; i < 20; i++) { const a = (i / 20) * 6.283, s = mesh(cyl(0.0045, 0.0045, 0.55, 6), steel, Math.cos(a) * 0.29, Math.sin(a) * 0.29, i % 2 ? 0.03 : -0.03); s.rotation.z = a - Math.PI / 2; s.rotation.x = 0; w.add(s); }
  w.position.y = 0.86; g.add(w);
  const curve = new THREE.CatmullRomCurve3([...Array(17)].map((_, i) => new THREE.Vector3(-0.72 + i * 0.09, 0.1 + Math.sin(i * 1.571) * 0.05, 0)));
  const wave = new THREE.TubeGeometry(curve, 90, 0.032, 10), teal = std("#2ba6a8", 0.35, 0.2);
  g.add(mesh(wave, teal, 0, 0.02, 0.07), mesh(wave, teal, 0, -0.05, -0.05), mesh(box(1.1, 0.06, 0.32), rubber, 0, 0.0));
  g.userData.tick = (s) => { w.rotation.z = -s * 0.5; g.rotation.y = -1.05 + Math.sin(s * 0.2) * 0.22; };
  return g;
}
function robot() {
  const g = new THREE.Group(), white = std("#e9e6df", 0.4, 0.1), dark = std("#23272b", 0.6, 0.3), red = std("#c8442f", 0.45);
  const eye = new THREE.MeshBasicMaterial({ color: "#ffd9a0" });
  for (const x of [-0.31, 0.31]) {
    const t = new THREE.Group(); t.position.set(x, 0.17, 0);
    t.add(mesh(box(0.16, 0.3, 0.42), dark)); for (const z of [-0.21, 0.21]) t.add(mesh(cyl(0.15, 0.15, 0.16).rotateZ(Math.PI / 2), dark, 0, 0, z));
    for (const z of [-0.2, 0, 0.2]) t.add(mesh(cyl(0.07, 0.07, 0.18).rotateZ(Math.PI / 2), white, 0, 0, z)); g.add(t);
  }
  g.add(mesh(box(0.46, 0.4, 0.46), white, 0, 0.42), mesh(box(0.48, 0.06, 0.48), red, 0, 0.5), mesh(box(0.2, 0.12, 0.02), dark, 0, 0.36, 0.235));
  const head = new THREE.Group(); head.position.y = 0.8; g.add(head);
  head.add(mesh(cyl(0.07, 0.09, 0.14), dark, 0, -0.14), mesh(box(0.42, 0.24, 0.28), white), mesh(box(0.36, 0.16, 0.02), dark, 0, 0, 0.145), mesh(cyl(0.012, 0.012, 0.24, 8), dark, 0.15, 0.22), mesh(new THREE.SphereGeometry(0.03, 16, 12), eye, 0.15, 0.35));
  for (const x of [-0.09, 0.09]) head.add(mesh(cyl(0.045, 0.045, 0.02).rotateX(Math.PI / 2), eye, x, 0, 0.158));
  g.rotation.y = -1.25;
  g.userData.tick = (s, p) => { head.rotation.y = -0.15 + p.sx * 0.55 + Math.sin(s * 0.6) * 0.12; head.rotation.x = p.sy * 0.22; };
  return g;
}
function lighthouse() {
  const g = new THREE.Group(), white = std("#eceae4", 0.6), blue = std("#2c5aa0", 0.5), dark = std("#20262d", 0.5, 0.4);
  g.add(mesh(cyl(0.44, 0.5, 0.1, 9), std("#6f7679", 0.95), 0, 0.05));
  for (let i = 0; i < 5; i++) { const y = 0.1 + i * 0.2, r = 0.25 - i * 0.022; g.add(mesh(cyl(r - 0.022, r, 0.2), i % 2 ? blue : white, 0, y + 0.1)); }
  g.add(mesh(cyl(0.21, 0.19, 0.04), dark, 0, 1.12), mesh(cyl(0.1, 0.1, 0.2, 8), new THREE.MeshBasicMaterial({ color: "#ffe6ae" }), 0, 1.24), mesh(new THREE.ConeGeometry(0.16, 0.15, 24), blue, 0, 1.41));
  const beamGeo = new THREE.ConeGeometry(0.32, 1.9, 28, 1, true).translate(0, -0.95, 0).rotateZ(Math.PI / 2);
  const beam = mesh(beamGeo, new THREE.MeshBasicMaterial({ color: "#ffe2a0", transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 1.24);
  g.add(beam);
  g.userData.tick = (s) => { beam.rotation.y = s * 0.7; };
  return g;
}

async function build({ scene, camera, renderer, tier, view, pointer, count }) {
  const high = tier === "high";
  const world = new THREE.Group(); scene.add(world);
  const load = imageLoader(renderer, tier);
  scene.fog = new THREE.Fog("#000", 16, 62);
  scene.environment = studioEnvironment(renderer, { base: "#20211f", key: "#fff1da", fill: "#bcd3dd" });

  const grain = canvasTexture(256, 256, (c, w, h) => {
    const d = c.createImageData(w, h);
    for (let i = 0; i < d.data.length; i += 4) { const v = 236 + Math.random() * 19; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    c.putImageData(d, 0, 0);
  }, { repeat: [2, 2] });
  const oak = canvasTexture(1024, 1024, (c, w, h) => {
    const row = h / 8;
    for (let r = 0; r < 8; r++) for (let k = -1; k < 3; k++) {
      const x = k * w / 2 + (r % 2) * w / 4 + (r % 3) * 60, l = 72 + ((r * 7 + k * 5 + 20) % 9) * 2.6;
      c.fillStyle = `hsl(30 16% ${l}%)`; c.fillRect(x, r * row, w / 2, row);
      c.globalAlpha = 0.09; c.strokeStyle = "#3a2412";
      for (let n = 0; n < 16; n++) { const y = r * row + Math.random() * row; c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + w / 6, y + 7 * Math.random(), x + w / 3, y - 7 * Math.random(), x + w / 2, y); c.stroke(); }
      c.globalAlpha = 1; c.fillStyle = "rgba(30,16,8,.55)"; c.fillRect(x, r * row, 2, row); c.fillRect(x, r * row, w / 2, 1.6);
    }
  }, { repeat: [2, 12] });
  oak.anisotropy = 8; oak.rotation = Math.PI / 2;
  const softShadow = canvasTexture(256, 160, (c, w, h) => { c.filter = "blur(16px)"; c.fillStyle = "#000"; c.fillRect(34, 34, w - 68, h - 68); });
  const blob = canvasTexture(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 14, 64, 64, 64); g.addColorStop(0, "rgba(0,0,0,.8)"); g.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });

  const trim = std("#fff", 0.6), ceiling = std("#fff", 1), panel = new THREE.MeshBasicMaterial({ color: "#fff", fog: false });
  const brass = std("#c79a4b", 0.28, 0.95), ebony = std("#15110e", 0.35, 0.2), plinthMat = std("#efece4", 0.75), card = std("#f7f4ec", 0.8);
  const walls = ROOMS.map(() => std("#fff", 0.93, 0, { map: grain }));
  const shadowMat = new THREE.MeshBasicMaterial({ map: softShadow, transparent: true, opacity: 0.55, depthWrite: false });
  const blobMat = new THREE.MeshBasicMaterial({ map: blob, transparent: true, opacity: 0.6, depthWrite: false });
  const pickable = [], tickers = [], spots = [];

  function hang(parent, tex, w, x, y, z, ry, frame, id) {
    const h = w * 9 / 16, g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = ry;
    const shadow = mesh(new THREE.PlaneGeometry(w * 1.42, h * 1.62), shadowMat, 0, -0.14, 0.004);
    const mat = mesh(new THREE.PlaneGeometry(w + 0.24, h + 0.24), card, 0, 0, 0.03);
    const pic = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: tex ? "#fff" : "#333" }), 0, 0, 0.036);
    pic.userData.pick = id; pickable.push(pic);
    g.add(shadow, mat, pic, mesh(frameGeometry(w + 0.2, h + 0.2, 0.075, 0.07), frame, 0, 0, 0.01));
    parent.add(g);
    return g;
  }

  // Load every picture in parallel; a missing file leaves a dark canvas, not a broken scene.
  const names = [...new Set(ROOMS.flatMap((r) => r.art || []))];
  const tex = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await load(n)])));
  const portrait = await new Promise((ok) => new THREE.TextureLoader().load(new URL("../headshot-640.webp", import.meta.url).href, (t) => { t.colorSpace = THREE.SRGBColorSpace; ok(t); }, undefined, () => ok(null)));

  ROOMS.forEach((room, i) => {
    const z0 = i === 0 ? 5 : FIRST - LEN * (i - 1), z1 = i === 0 ? FIRST : z0 - LEN, len = z0 - z1, mid = (z0 + z1) / 2, wall = walls[i];
    const lastRoom = i === ROOMS.length - 1;
    for (const s of [-1, 1]) {
      world.add(mesh(box(0.2, H, len), wall, s * (W / 2 + 0.1), H / 2, mid), mesh(box(0.06, 0.24, len), trim, s * (W / 2 - 0.03), 0.12, mid), mesh(box(0.1, 0.12, len), trim, s * (W / 2 - 0.05), H - 0.06, mid));
    }
    world.add(mesh(box(W, 0.1, len), ceiling, 0, H + 0.05, mid), mesh(box(W * 0.46, 0.04, len * 0.6), panel, 0, H - 0.02, mid));
    // Partition with a doorway. Each face takes the colour of its own room.
    const side = (W - DOOR_W) / 2;
    const faces = lastRoom ? [[z1 + 0.05, wall, 0.1]] : [[z1 + WALL / 4, wall, WALL / 2], [z1 - WALL / 4, walls[i + 1], WALL / 2]];
    for (const [z, m, d] of faces) {
      if (lastRoom) { world.add(mesh(box(W, H, d), m, 0, H / 2, z)); continue; }
      for (const s of [-1, 1]) world.add(mesh(box(side, H, d), m, s * (DOOR_W / 2 + side / 2), H / 2, z));
      world.add(mesh(box(DOOR_W, H - DOOR_H, d), m, 0, (H + DOOR_H) / 2, z));
    }
    if (!lastRoom) {
      for (const s of [-1, 1]) world.add(mesh(box(0.13, DOOR_H + 0.13, WALL + 0.1), trim, s * (DOOR_W / 2 + 0.03), DOOR_H / 2, z1));
      world.add(mesh(box(DOOR_W + 0.2, 0.13, WALL + 0.1), trim, 0, DOOR_H + 0.03, z1));
    }
    const spot = new THREE.SpotLight("#ffe7c2", 60, 16, 0.72, 0.75, 1.7);
    if (i === 0) {
      const g = new THREE.Group(); g.position.set(2.95, 2.15, z1 + WALL / 2 + 0.005);
      g.add(mesh(new THREE.PlaneGeometry(2.5, 2.6), shadowMat, 0, -0.12, 0.004), mesh(new THREE.PlaneGeometry(1.7, 1.7), new THREE.MeshBasicMaterial({ map: portrait, toneMapped: false }), 0, 0, 0.036), mesh(frameGeometry(1.7, 1.7, 0.09, 0.08), brass, 0, 0, 0.01));
      world.add(g);
      const bench = new THREE.Group(); bench.position.set(-2.5, 0, -3.4);
      bench.add(mesh(box(1.9, 0.09, 0.5), std("#6b4326", 0.45), 0, 0.46), mesh(box(0.07, 0.42, 0.4), ebony, -0.72, 0.21), mesh(box(0.07, 0.42, 0.4), ebony, 0.72, 0.21));
      const b = mesh(new THREE.PlaneGeometry(2.6, 1).rotateX(-Math.PI / 2), blobMat, 0, 0.006, 0); bench.add(b); world.add(bench);
      spot.position.set(1.6, H - 0.4, -1.6); spot.target.position.set(2.7, 1.8, z1);
    } else {
      const s = sideOf(i), ry = -s * Math.PI / 2, frame = i % 2 ? ebony : brass;
      hang(world, tex[room.art[0]], 4.2, s * (W / 2 - 0.005), 2.25, mid, ry, frame, room.id);
      if (!lastRoom) [1, 2].forEach((k) => room.art[k] && hang(world, tex[room.art[k]], 1.95, (k === 1 ? -s : s) * 2.98, 2.1, z1 + WALL / 2 + 0.005, 0, frame, room.id));
      else room.art[1] && hang(world, tex[room.art[1]], 3.4, 0, 2.2, z1 + 0.105, 0, frame, room.id);
      const plate = mesh(box(0.012, 0.2, 0.3), card, s * (W / 2 - 0.01), 1.35, mid - 2.45); world.add(plate);
      const px = s * 3.7, pz = mid + 2.85, plinth = mesh(box(0.95, 0.86, 0.95), plinthMat, px, 0.43, pz);
      const obj = room.object(); obj.position.set(px, 0.86, pz); obj.traverse((o) => { if (o.isMesh) { o.userData.pick = room.id; pickable.push(o); } });
      world.add(plinth, obj, mesh(new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2), blobMat, px, 0.006, pz));
      if (obj.userData.tick) tickers.push([obj, i]);
      spot.position.set(-s * 0.4, H - 0.3, mid + 0.6); spot.target.position.set(s * W / 2, 1.9, mid + 0.35);
    }
    spots.push(spot); scene.add(spot, spot.target);
  });

  const floorLen = LEN * (ROOMS.length - 1) + 12;
  const floorMat = std("#fff", 0.42, 0, { map: oak, transparent: high, envMapIntensity: 0.35 });
  const solid = { value: 0.8 };
  if (high) floorMat.onBeforeCompile = (s) => {
    // Polished wood: at a low angle the reflection below shows through.
    s.uniforms.uSolid = solid;
    s.fragmentShader = "uniform float uSolid;\n" + s.fragmentShader.replace("#include <opaque_fragment>", "float graze = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.4);\ndiffuseColor.a = mix(uSolid + 0.12, uSolid - 0.3, graze);\n#include <opaque_fragment>");
  };
  const floor = mesh(new THREE.PlaneGeometry(W, floorLen).rotateX(-Math.PI / 2), floorMat, 0, 0, 5 - floorLen / 2);
  scene.add(floor);
  // The reflection is the room itself, drawn upside down under the floor.
  let mirror = null;
  if (high) {
    mirror = world.clone(true); mirror.scale.y = -1; scene.add(mirror);
    mirror.traverse((o) => { o.userData = {}; });
  }
  const mirrored = [];
  if (mirror) tickers.forEach(([obj]) => mirrored.push([obj, mirror.children[world.children.indexOf(obj)]]));

  const hemi = new THREE.HemisphereLight("#fff", "#888", 1); scene.add(hemi);

  /* Camera path: opening view, then for each room a doorway and a standing place. */
  const P = [], D = [];
  const put = (p, look) => { P.push(new THREE.Vector3(...p)); D.push(new THREE.Vector3(...look).sub(P.at(-1)).normalize()); };
  put([0.35, 1.72, 2.6], [0.35, 1.9, -20]);
  for (let i = 1; i < ROOMS.length; i++) {
    const door = FIRST - LEN * (i - 1), s = sideOf(i), m = zMid(i);
    put([0, 1.7, door + 0.4], [s * 0.9, 1.75, door - 9]);
    put([-s * 3.2, 1.72, m + 0.9], [s * W / 2, 2.0, m + 0.12]);
  }
  const posCurve = new THREE.CatmullRomCurve3(P, false, "catmullrom", 0.35), dirCurve = new THREE.CatmullRomCurve3(D, false, "catmullrom", 0.35);
  const p = new THREE.Vector3(), d = new THREE.Vector3(), right = new THREE.Vector3();

  return {
    setTheme(name) {
      const m = MOOD[name];
      scene.fog.color.set(m.fog); scene.background = new THREE.Color(m.fog);
      ROOMS.forEach((r, i) => walls[i].color.set(r[name]));
      trim.color.set(m.trim); ceiling.color.set(m.ceiling); panel.color.set(m.panel).multiplyScalar(m.panelK);
      hemi.color.set(m.sky); hemi.groundColor.set(m.ground); hemi.intensity = m.hemi;
      spots.forEach((s) => { s.intensity = m.spot; });
      floorMat.color.set(m.floor); solid.value = m.floorSolid; renderer.toneMappingExposure = m.exposure;
      shadowMat.opacity = name === "dark" ? 0.6 : 0.32; blobMat.opacity = name === "dark" ? 0.75 : 0.35;
      scene.environmentIntensity = name === "dark" ? 0.5 : 0.8;
    },
    update(t, dt, time) {
      const n = ROOMS.length - 1, tt = Math.min(Math.max(t, 0), n), i = Math.min(Math.floor(tt), n - 1), f = tt - i;
      const eased = i + smooth(0.1, 0.92, f), u = eased / n;
      posCurve.getPoint(u, p); dirCurve.getPoint(u, d); d.normalize();
      // How close we are to standing in front of a work (1) rather than walking (0).
      const near = 1 - smooth(0, 0.42, Math.abs(eased - Math.round(eased))), k = Math.round(eased), work = k > 0;
      right.set(-d.z, 0, d.x);
      p.addScaledVector(right, pointer.sx * 0.22); p.y += -pointer.sy * 0.1;
      if (view.portrait) p.addScaledVector(d, work ? -0.55 * near : 0);
      camera.position.copy(p);
      camera.lookAt(p.x + d.x, p.y + d.y - pointer.sy * 0.012, p.z + d.z);
      camera.fov = view.portrait ? 64 : lerp(48, 44, near) * (view.aspect < 1.4 ? 1.18 : 1);
      const room = work ? sideOf(k) : 1;
      view.shiftX = view.portrait ? (work ? 0 : -0.4) * near : near * (work ? 0.27 * room : 0.3);
      view.shiftY = near * (view.portrait ? (work ? 0.42 : 0.3) : 0.02);
      for (const [o, r] of tickers) if (Math.abs(r - eased) < 1.4) o.userData.tick(time, pointer);
      for (const [a, b] of mirrored) copyPose(a, b);
    },
    pick(ray) {
      const hit = ray.intersectObjects(pickable, false)[0];
      return hit && hit.distance < 9 ? hit.object.userData.pick : null;
    },
  };
}
function copyPose(a, b) {
  b.rotation.copy(a.rotation);
  for (let i = 0; i < a.children.length; i++) copyPose(a.children[i], b.children[i]);
}

export const start = (stage, canvas) => runStage({ stage, canvas, build });
