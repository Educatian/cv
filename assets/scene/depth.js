// Depth for ordinary page content: sections that stand up as they arrive, cards that lean towards
// the pointer, and items that settle from a slight tilt. Transforms only, so text is always readable
// and nothing is hidden when this file does not run.
(() => {
  "use strict";
  const root = document.documentElement;
  if (!root.classList.contains("scene-on") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* Sections: hinged at the top edge, lying back until they reach the reader. */
  const sheets = [...document.querySelectorAll(".sheet")].map((el) => ({ el, at: -1 }));
  let queued = false;
  function stand() {
    queued = false;
    const h = innerHeight, tops = sheets.map((s) => s.el.getBoundingClientRect().top - (s.shift || 0));
    sheets.forEach((s, i) => {
      const k = Math.min(1, Math.max(0, (h - tops[i]) / (h * 0.62))), v = k * k * (3 - 2 * k);
      if (v === s.at) return;
      s.at = v;
      const r = 1 - v;
      s.el.style.transform = r < 0.001 || k <= 0 ? "" : `perspective(1500px) rotateX(${(-r * (fine ? 15 : 8)).toFixed(2)}deg) scale(${(1 - r * 0.09).toFixed(4)})`;
    });
  }
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(stand); } };
  addEventListener("scroll", ask, { passive: true }); addEventListener("resize", ask); stand();

  /* Items settle once, the first time they are seen. New list items are picked up as they appear. */
  const kinds = ".person, .picks > li, .proj > li, .games > li, .people > li, .areas > li, .lab-course-card, .rows > li, .grants > li, .nums > div, .two > div, .portrait, .feature, .programs > li";
  const seen = new IntersectionObserver((list) => {
    list.filter((e) => e.isIntersecting).forEach((e, i) => {
      seen.unobserve(e.target);
      e.target.style.setProperty("--wait", `${Math.min(i, 8) * 55}ms`);
      e.target.classList.add("settled");
      setTimeout(() => e.target.classList.remove("rise", "settled"), 1500);
    });
  }, { rootMargin: "0px 0px -6% 0px" });
  const known = new WeakSet();
  const watch = () => document.querySelectorAll(kinds).forEach((el) => {
    if (known.has(el)) return;
    known.add(el);
    if (el.getBoundingClientRect().top > innerHeight) { el.classList.add("rise"); seen.observe(el); }
  });
  watch();
  new MutationObserver(watch).observe(document.querySelector("main"), { childList: true, subtree: true });

  /* Cards lean towards the pointer. */
  if (!fine) return;
  let card = null, box = null;
  const reset = () => { if (card) { card.classList.remove("leaning"); ["--rx", "--ry"].forEach((k) => card.style.setProperty(k, "0deg")); card = null; } };
  addEventListener("pointermove", (e) => {
    const next = e.target.closest?.(".tilt, .person, .proj > li, .picks > li, .games > li, .lab-course-card");
    if (next !== card) { reset(); card = next; if (card) { box = card.getBoundingClientRect(); card.classList.add("leaning"); } }
    if (!card) return;
    const x = (e.clientX - box.left) / box.width - 0.5, y = (e.clientY - box.top) / box.height - 0.5;
    card.style.setProperty("--ry", `${(x * 11).toFixed(2)}deg`); card.style.setProperty("--rx", `${(-y * 9).toFixed(2)}deg`);
    card.style.setProperty("--gx", `${((x + 0.5) * 100).toFixed(1)}%`); card.style.setProperty("--gy", `${((y + 0.5) * 100).toFixed(1)}%`);
  }, { passive: true });
  addEventListener("scroll", reset, { passive: true });
  root.addEventListener("pointerleave", reset);
})();
