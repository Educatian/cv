// The personal site: every journal article is one page, printed with its own title.
// The same pages form a tower, group by research topic, line up by year, drift between sections
// and end as one stack. All of it is drawn from the CV data.
import { THREE, runStage, canvasTexture, studioEnvironment, smooth, lerp, clamp } from "./stage.js";

const W = 1, H = 1.36;
const MOOD = {
  light: { back: "#e4e9e3", paper: "#ffffff", key: 2.35, keyColor: "#fffdf8", hemi: 1.6, sky: "#ffffff", ground: "#c9cfc4", env: 0.35, shadow: 0.16, dust: "#8c9a8f", dustK: 0.45, link: "#4b5a53", linkK: 0.4 },
  dark: { back: "#0f1714", paper: "#fbfaf6", key: 2.5, keyColor: "#fff0dc", hemi: 0.62, sky: "#a9cfc4", ground: "#1c211c", env: 0.2, shadow: 0.55, dust: "#ffd9a0", dustK: 0.75, link: "#d9e2dc", linkK: 0.3 },
};
const rnd = (i, k = 0) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

function sheetGeometry() {
  // A thin page with a slight curl. The front carries print, the edge carries the topic colour.
  const g = new THREE.BoxGeometry(W, H, 0.014, 10, 1, 1), p = g.attributes.position, n = g.attributes.normal;
  const face = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    face[i] = n.getZ(i) > 0.5 ? 1 : n.getZ(i) < -0.5 ? 2 : 0;
    const x = p.getX(i) / W; p.setZ(i, p.getZ(i) + x * x * 0.16);
  }
  g.setAttribute("face", new THREE.BufferAttribute(face, 1));
  g.computeVertexNormals();
  return g;
}

function wrap(c, text, x, y, width, line, max) {
  const words = text.split(" "); let row = "", n = 0;
  for (const w of words) {
    if (row && c.measureText(`${row} ${w}`).width > width) {
      if (++n === max) { c.fillText(`${row}…`, x, y); return y + line; }
      c.fillText(row, x, y); y += line; row = w;
    } else row = row ? `${row} ${w}` : w;
  }
  c.fillText(row, x, y); return y + line;
}

function printPages(pages, cols, rows, cw, ch) {
  return canvasTexture(cols * cw, rows * ch, (c) => {
    const u = cw / 400;
    c.textBaseline = "top";
    pages.forEach((p, i) => {
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch, m = 40 * u, w = cw - m * 2;
      c.save(); c.beginPath(); c.rect(x, y, cw, ch); c.clip();
      c.fillStyle = "#fff"; c.fillRect(x, y, cw, ch);
      c.fillStyle = p.color; c.fillRect(x, y, cw, 14 * u);
      c.fillStyle = "#5d665f"; c.font = `600 ${15 * u}px Familjen, sans-serif`;
      let ty = wrap(c, `${p.venue}, ${p.year}`, x + m, y + 38 * u, w, 19 * u, 2) + 12 * u;
      c.fillStyle = "#131c17"; c.font = `700 ${29 * u}px Familjen, sans-serif`;
      ty = wrap(c, p.title, x + m, ty, w, 33 * u, 7) + 8 * u;
      c.fillStyle = "#3c4741"; c.font = `400 ${16 * u}px "Source Serif", serif`;
      ty = wrap(c, p.authors, x + m, ty, w, 21 * u, 2) + 14 * u;
      // Body text is indicated, not reproduced.
      c.fillStyle = "#d5d9d3";
      for (let k = 0; ty < y + ch - 44 * u; k++, ty += 12 * u) c.fillRect(x + m, ty, w * (k % 7 === 6 ? 0.55 : 0.94 + rnd(i, k) * 0.06), 4 * u);
      c.restore();
    });
  });
}

async function build({ scene, camera, renderer, tier, view, pointer, views }) {
  const high = tier === "high", { pages, topics } = window.__cv.record, N = pages.length;
  const names = views.map((v) => v.dataset.view);
  await Promise.all([document.fonts.load("700 20px Familjen"), document.fonts.load('400 16px "Source Serif"')]).catch(() => {});

  const env = studioEnvironment(renderer, { base: "#8f968f", key: "#fff2dc", fill: "#cfe2dc" });
  scene.environment = env;
  scene.background = new THREE.Color(); scene.fog = new THREE.Fog("#fff", 14, 34);

  /* Pages */
  const cols = 10, rows = Math.ceil(N / cols), cw = high ? 400 : 200, ch = Math.round(cw * H / W);
  const atlas = printPages(pages, cols, rows, cw, ch);
  atlas.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const geo = sheetGeometry();
  const cell = new Float32Array(N * 2), tint = new Float32Array(N * 3), lit = new Float32Array(N).fill(1), col = new THREE.Color();
  pages.forEach((p, i) => { cell[i * 2] = i % cols; cell[i * 2 + 1] = rows - 1 - Math.floor(i / cols); col.set(p.color).toArray(tint, i * 3); });
  geo.setAttribute("cell", new THREE.InstancedBufferAttribute(cell, 2));
  geo.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
  const litAttr = new THREE.InstancedBufferAttribute(lit, 1); litAttr.setUsage(THREE.DynamicDrawUsage); geo.setAttribute("lit", litAttr);
  const mat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.72, metalness: 0 });
  const uni = { grid: { value: new THREE.Vector2(cols, rows) }, back: { value: new THREE.Color() } };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float face, lit; attribute vec2 cell; attribute vec3 tint; varying float vFace, vLit; varying vec2 vCell, vPage; varying vec3 vTint;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvFace = face; vLit = lit; vCell = cell; vPage = uv; vTint = tint;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec2 grid; uniform vec3 back; varying float vFace, vLit; varying vec2 vCell, vPage; varying vec3 vTint;")
      .replace("#include <map_fragment>", `vec4 print = texture2D(map, (vCell + clamp(vPage, 0.004, 0.996)) / grid);
        diffuseColor.rgb = vFace > 1.5 ? diffuse * mix(vec3(1.0), vTint, 0.16) : vFace > 0.5 ? diffuse * print.rgb : vTint;`)
      .replace("#include <opaque_fragment>", "outgoingLight = mix(back, outgoingLight, vLit);\n#include <opaque_fragment>");
  };
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = high;
  scene.add(mesh);

  /* Light, floor, dust */
  const hemi = new THREE.HemisphereLight(), key = new THREE.DirectionalLight(), rim = new THREE.DirectionalLight("#ffffff", 0.5);
  key.position.set(-6, 9, 9); rim.position.set(7, 2, -6); scene.add(hemi, key, rim);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.2 }));
  floor.receiveShadow = true; floor.visible = high; scene.add(floor);
  if (high) {
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03; key.shadow.radius = 7;
    Object.assign(key.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 });
  }
  const D = high ? 260 : 90, dp = new Float32Array(D * 3);
  for (let i = 0; i < D; i++) { dp[i * 3] = (rnd(i) - 0.5) * 22; dp[i * 3 + 1] = (rnd(i, 1) - 0.5) * 12; dp[i * 3 + 2] = (rnd(i, 2) - 0.5) * 14; }
  const dustGeo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(dp, 3));
  const dot = canvasTexture(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "#fff"); g.addColorStop(0.3, "rgba(255,255,255,.5)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
  const dustMat = new THREE.PointsMaterial({ size: 0.055, map: dot, transparent: true, depthWrite: false });
  const dust = new THREE.Points(dustGeo, dustMat); scene.add(dust);

  /* Topics: one group per tag, joined where articles share both tags. */
  const T = topics.length, hubs = topics.map(() => new THREE.Vector3());
  const place = () => hubs.forEach((v, k) => {
    const a = Math.PI / 2 - (k / T) * Math.PI * 2, rx = view.portrait ? 1.2 : Math.min(3.3, view.aspect * 2.06), ry = view.portrait ? 1.55 : 2.55;
    v.set(Math.cos(a) * rx, Math.sin(a) * ry, Math.sin(a * 2 + 0.6) * 0.8);
  });
  place();
  const slot = new Int16Array(N), order = new Int16Array(N), size = new Int16Array(T);
  // An article with several tags stands in the group that has the fewest pages so far.
  pages.forEach((p, i) => {
    const own = topics.map((t, k) => p.tags.includes(t.tag) ? k : -1).filter((k) => k >= 0);
    const k = own.length ? own.reduce((a, b) => size[b] < size[a] ? b : a) : 0;
    slot[i] = own.length ? k : -1; order[i] = own.length ? size[k]++ : i % 7;
  });
  const linkGroup = new THREE.Group(), links = [];
  const drawLinks = () => {
    links.splice(0).forEach((l) => { linkGroup.remove(l.mesh); l.mesh.geometry.dispose(); l.mesh.material.dispose(); });
    for (let a = 0; a < T; a++) for (let b = a + 1; b < T; b++) {
      const shared = pages.filter((p) => p.tags.includes(topics[a].tag) && p.tags.includes(topics[b].tag)).length;
      if (shared < 2) continue;
      const mid = hubs[a].clone().add(hubs[b]).multiplyScalar(0.32); mid.z -= 1.1;
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(hubs[a], mid, hubs[b]), 40, (0.005 + shared * 0.0026) * (view.portrait ? 0.5 : 1), 6), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      m.position.z = -0.5; linkGroup.add(m); links.push({ mesh: m, a, b });
    }
  };
  drawLinks(); scene.add(linkGroup);

  /* Years */
  const first = Math.min(...pages.map((p) => +p.year)), span = Math.max(...pages.map((p) => +p.year)) - first + 1, level = new Int16Array(N), tall = {};
  [...pages.keys()].reverse().forEach((i) => { level[i] = tall[pages[i].year] = (tall[pages[i].year] ?? -1) + 1; });

  /* Labels are ordinary text, moved to follow the scene. They repeat what the lists already say. */
  const layer = document.querySelector("#labels");
  const label = (cls, html) => { const el = document.createElement("span"); el.className = cls; el.innerHTML = html; layer.append(el); return el; };
  const topicLabels = topics.map((t) => label("tl", `${t.label} <b>${t.count}</b>`));
  const yearLabels = Object.keys(tall).map((y) => ({ y: +y, el: label("yl", y), n: label("yn", tall[y] + 1) }));
  const tip = label("tip", "");

  /* The states. Each writes a position, a rotation and a size for page i. */
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  const sheet = { p: P, q: Q, s: 1 };
  const states = {
    tower(i, time, u) {
      const v = i / (N - 1), a = -i * 0.445 + time * 0.045 + u * 3.4, y = lerp(3.15, -3.05, v), r = 1.62 + 1.15 * (1.9 * v - 0.85) ** 2;
      P.set(Math.sin(a) * r, y + Math.sin(time * 0.5 + i) * 0.03, Math.cos(a) * r);
      E.set((v - 0.45) * -0.55, a + 0.5, 0.05, "YXZ"); sheet.s = 1.08;
    },
    topics(i, time) {
      const k = slot[i];
      if (k < 0) { P.set((rnd(i) - 0.5) * 1.6, (rnd(i, 1) - 0.5) * 1.2, -2.6); E.set(0, 0, 0); sheet.s = 0.4; return; }
      const j = order[i], a = j * 2.4 + k, r = (view.portrait ? 0.17 : 0.3) * Math.sqrt(j + 0.35);
      P.copy(hubs[k]); P.x += Math.cos(a) * r; P.y += Math.sin(a) * r * 1.1 + Math.sin(time * 0.6 + k) * 0.05; P.z += 0.35 - j * 0.045;
      E.set(-0.08, Math.sin(time * 0.3 + i) * 0.12 - P.x * 0.05, Math.sin(a) * 0.16); sheet.s = view.portrait ? 0.27 : 0.54;
    },
    years(i, time) {
      const k = +pages[i].year - first, j = level[i], gap = view.portrait ? 0.36 : 0.94;
      P.set((k - (span - 1) / 2) * gap, -2.55 + j * 0.3, -j * 0.07);
      E.set(-0.2, Math.sin(time * 0.35 + k * 0.4) * 0.05, 0); sheet.s = view.portrait ? 0.33 : 0.82;
    },
    drift(i, time, u, n) {
      const s = (i / N + time * 0.006 + u * 0.32 + n * 0.37) % 1, a = s * 7.4 + n * 1.7;
      P.set(lerp(-10, 10, s) * (n % 2 ? -1 : 1), Math.sin(a) * 1.5 + (rnd(i) - 0.5) * 1.5, Math.cos(a) * 2.6 + (rnd(i, 1) - 0.5) * 1.6);
      E.set(-0.35 + Math.sin(a) * 0.35, Math.cos(a) * 0.8 + (rnd(i, 2) - 0.5) * 0.6, Math.sin(a + i) * 0.3); sheet.s = 1;
    },
    stack(i, time) {
      const j = N - 1 - i, top = i === 0;
      P.set((rnd(i) - 0.5) * 0.12, -2.1 + j * 0.034 + (top ? 0.62 + Math.sin(time * 0.8) * 0.06 : 0), (rnd(i, 1) - 0.5) * 0.12);
      E.set(-Math.PI / 2 + (top ? 0.42 : 0), 0, (rnd(i, 2) - 0.5) * 0.2 + (top ? 0.25 + Math.sin(time * 0.4) * 0.08 : 0)); sheet.s = 1.9;
    },
  };
  // Camera: position, target, field of view, sideways and upward shift, floor height.
  const shots = {
    tower: () => view.portrait ? [0, 1.2, 19, 0, 0, 40, 0, 0.27, -4.05] : [0, 1.5, 14.2, 0, -0.1, 36, 0.46, -0.1, -4.05],
    topics: () => view.portrait ? [0, 0, 13, 0, 0, 40, 0, 0.36, -8] : [0, 0.3, 14.2, 0, 0, 36, 0.33, 0.0, -9],
    years: () => view.portrait ? [0, 0.3, 18, 0, -0.6, 34, 0, -0.2, -3] : [0, 0.8, 14.6, 0, -0.2, 34, 0, -0.12, -3.05],
    drift: () => [0, 0.2, 9.5, 0, 0, view.portrait ? 52 : 40, 0, 0, -9],
    stack: () => view.portrait ? [2.6, 3.6, 14.4, 0, -0.9, 34, 0, 0.29, -2.14] : [3.2, 3.3, 9.8, 0, -0.75, 34, 0.44, -0.04, -2.14],
  };

  const pa = new THREE.Vector3(), qa = new THREE.Quaternion(), M = new THREE.Matrix4(), S = new THREE.Vector3(), V = new THREE.Vector3(), tilt = new THREE.Quaternion();
  let focus = -1, hovered = -1, wasPortrait = view.portrait, now = "tower", tipAt = null;
  const reach = new Float32Array(N);
  const linkColor = new THREE.Color(); let linkK = 0.4, dustK = 0.5;
  addEventListener("topicfocus", (e) => { focus = topics.findIndex((t) => t.tag === e.detail); });

  const show = (el, v, k) => {
    if (k < 0.02) { if (el.style.opacity !== "0") el.style.opacity = "0"; return; }
    V.copy(v).project(camera);
    el.style.opacity = k.toFixed(2);
    el.style.transform = `translate(-50%, 0) translate(${((V.x + 1) / 2 * view.w).toFixed(1)}px, ${((1 - V.y) / 2 * view.h).toFixed(1)}px)`;
  };

  return {
    setTheme(name) {
      const m = MOOD[name];
      scene.background.set(m.back); scene.fog.color.set(m.back); uni.back.value.set(m.back);
      mat.color.set(m.paper); hemi.color.set(m.sky); hemi.groundColor.set(m.ground); hemi.intensity = m.hemi * (high ? 1 : 1.25);
      key.color.set(m.keyColor); key.intensity = m.key; scene.environmentIntensity = m.env; floor.material.opacity = m.shadow;
      dustMat.color.set(m.dust); dustK = m.dustK; linkColor.set(m.link); linkK = m.linkK; links.forEach((l) => l.mesh.material.color.copy(linkColor));
    },
    update({ t, local, dt, time }) {
      if (wasPortrait !== view.portrait) { wasPortrait = view.portrait; place(); drawLinks(); links.forEach((l) => l.mesh.material.color.copy(linkColor)); }
      const i0 = Math.min(Math.floor(t), names.length - 1), i1 = Math.min(i0 + 1, names.length - 1), f = t - i0;
      const A = names[i0], B = names[i1], e = smooth(0, 1, f);
      now = e < 0.5 ? A : B;
      const topicK = (A === "topics" ? 1 - smooth(0, 0.35, f) : 0) + (B === "topics" && A !== "topics" ? smooth(0.65, 1, f) : 0);
      const yearK = (A === "years" ? 1 - smooth(0, 0.3, f) : 0) + (B === "years" && A !== "years" ? smooth(0.7, 1, f) : 0);

      /* Camera */
      const a = shots[A](), b = shots[B](), c = a.map((v, k) => lerp(v, b[k], e)), spin = topicK * (local[names.indexOf("topics")] - 0.5) * 0.5;
      const dist = Math.hypot(c[0] - c[3], c[2]), ang = Math.atan2(c[0], c[2]) + spin + pointer.sx * 0.09;
      camera.position.set(c[3] + Math.sin(ang) * dist, c[1] - pointer.sy * 0.55, Math.cos(ang) * dist);
      camera.lookAt(c[3], c[4], 0); camera.fov = c[5] * (view.aspect > 0.85 && view.aspect < 1.45 ? 1.16 : 1);
      view.shiftX = c[6]; view.shiftY = c[7]; floor.position.y = c[8];
      camera.updateMatrixWorld();

      /* Pages */
      const ph = 1 - Math.exp(-dt * 6);
      for (let i = 0; i < N; i++) {
        states[A](i, time, local[i0], i0); pa.copy(P); qa.setFromEuler(E); let s = sheet.s;
        if (e > 0) {
          const d = rnd(i, 5) * 0.4, k = smooth(d, d + 0.6, f);
          states[B](i, time, local[i1], i1); Q.setFromEuler(E);
          pa.lerp(P, k); qa.slerp(Q, k); s = lerp(s, sheet.s, k);
          const arc = Math.sin(k * Math.PI); pa.z += arc * (0.6 + rnd(i, 6) * 1.6); pa.x += arc * (rnd(i, 7) - 0.5) * 2.4; pa.y += arc * (rnd(i, 8) - 0.5) * 1.6;
        }
        // Pages near the pointer lean towards the reader.
        V.copy(pa).project(camera);
        const dx = V.x - view.shiftX * 0 - pointer.sx, dy = V.y + pointer.sy, near = pointer.on * Math.exp(-(dx * dx * view.aspect * view.aspect + dy * dy) * 9) * (1 - topicK * 0.6);
        const has = focus < 0 || topicK < 0.05 || pages[i].tags.includes(topics[focus].tag);
        const want = (i === hovered ? 1 : near * 0.45) + (focus >= 0 && has ? topicK * 0.5 : 0);
        reach[i] += (want - reach[i]) * ph;
        lit[i] += ((has ? 1 : 0.16) - lit[i]) * ph;
        if (reach[i] > 0.002) {
          V.copy(camera.position).sub(pa).normalize(); pa.addScaledVector(V, reach[i] * 0.9);
          tilt.copy(camera.quaternion); qa.slerp(tilt, reach[i] * (i === hovered ? 0.7 : 0.35));
        }
        M.compose(pa, qa, S.setScalar(s * (1 + reach[i] * 0.06))); mesh.setMatrixAt(i, M);
      }
      mesh.instanceMatrix.needsUpdate = true; litAttr.needsUpdate = true; mesh.boundingSphere = null;

      linkGroup.visible = topicK > 0.01;
      links.forEach((l) => { l.mesh.material.opacity = topicK * linkK * (focus < 0 ? 1 : l.a === focus || l.b === focus ? 2 : 0.15); });
      topicLabels.forEach((el, k) => { V.copy(hubs[k]); V.y -= view.portrait ? 0.5 + (k % 2) * 0.24 : 1.2; V.z += 0.5; S.copy(V); show(el, S, topicK * (focus < 0 || focus === k ? 1 : 0.35)); });
      yearLabels.forEach(({ y, el, n }) => {
        const x = (y - first - (span - 1) / 2) * (view.portrait ? 0.36 : 0.94);
        S.set(x, view.portrait ? -2.85 : -3.2, 0.3); show(el, S, view.portrait && y !== first && (first + span - 1 - y) % 2 ? 0 : yearK);
        S.set(x, -2.55 + tall[y] * 0.3 + (view.portrait ? 0.62 : 0.92), -tall[y] * 0.07); show(n, S, yearK);
      });
      dust.rotation.y = time * 0.01; dust.position.y = Math.sin(time * 0.2) * 0.2; dustMat.opacity = dustK * (1 - yearK * 0.7);
      if (tipAt && hovered >= 0) tip.style.transform = `translate(${tipAt[0]}px, ${tipAt[1]}px)`;
    },
    pick(ray) {
      if (now === "drift") return null;
      const hit = ray.intersectObject(mesh, false)[0];
      return hit ? { page: hit.instanceId } : null;
    },
    hover(hit, e) {
      const i = hit ? hit.page : -1;
      if (i !== hovered) {
        hovered = i; document.documentElement.style.cursor = i < 0 ? "" : "pointer"; tip.style.opacity = i < 0 ? "0" : "1";
        if (i >= 0) tip.textContent = `${pages[i].title} (${pages[i].year})`;
      }
      if (i >= 0) tipAt = [Math.min(e.clientX + 16, view.w - 300), e.clientY + 18];
    },
  };
}

export const start = (canvas) => runStage({ canvas, build, fov: 36, toneMapping: THREE.NeutralToneMapping });
