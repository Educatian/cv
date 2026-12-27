// Personal site: renders the CV data, runs the page controls, and starts the 3D gallery when allowed.
(() => {
  "use strict";
  const data = window.__cvSiteData || {};
  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const put = (name, html) => { const el = $(`[data-list="${name}"]`); if (el) el.innerHTML = html; };
  const url = (v) => /^https?:\/\//.test(v || "") ? v.replace("http://dx.doi.org/", "https://doi.org/") : "";
  const slug = (v = "") => v.toLowerCase().replace(/^https?:\/\/doi\.org\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const doiOf = (v = "") => (v.match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i) || [""])[0].replace(/[)\].,;]+$/, "");
  const num = (v) => Number(v).toLocaleString("en-US");
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

  /* Publications: the same ids as before, so old detail links keep working.
     alias is the title-based id without its year. It finds a paper whose id changed when its DOI was added. */
  const unregistered = new Set(["10.7468/mathedu.2024.63.2.1"]); // TODO: doi.org does not know this DOI (2026-12-25). Shown as text until it resolves.
  const pubs = (data.publications || []).map((p) => {
    const doi = doiOf(url(p.link));
    return { ...p, link: url(p.link), doi, dead: unregistered.has(doi), id: slug(doi || `${p.year}-${p.title}-${p.venue}`), alias: slug(`${p.title}-${p.venue}`) };
  });
  const journalKey = (venue) => String(venue).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
  const cover = (venue) => window.__journalCovers?.[journalKey(venue)];
  const metrics = (venue) => { const m = window.__journalMetrics?.[journalKey(venue)]; return m ? ` <span class="ix">[${esc(m)}]</span>` : ""; };
  const coverTag = (f) => f ? `<img class="cover" src="assets/journal-covers/thumb/${esc(f)}" alt="" width="51" height="69" loading="lazy">` : '<span class="blank" aria-hidden="true"></span>';
  const coverImg = (venue) => coverTag(cover(venue));
  const bookCover = (c) => window.__bookCovers?.[journalKey(c.bookTitle.replace(/\(pp?\..*$/, ""))] || window.__bookCovers?.[doiOf(c.link).split("_")[0]];
  const me = (authors) => esc(authors).replace(/Moon, J\./g, "<b>Moon, J.</b>");
  const stop = (s) => /[.!?]$/.test(s) ? s : `${s}.`;
  const apa = (p) => `${p.authors} (${/in press/i.test(p.status) ? "in press" : p.year}). ${stop(p.title)} ${stop(p.venue)}${p.link ? ` ${p.link}` : ""}`;
  const bib = (p) => `@article{${p.authors.split(",")[0].replace(/\W/g, "")}${p.year}${p.title.split(" ")[0].replace(/\W/g, "")},\n  author = {${p.authors.replace(/&/g, "\\&")}},\n  title = {${p.title.replace(/&/g, "\\&")}},\n  journal = {${p.venue.replace(/&/g, "\\&")}},\n  year = {${p.year}}${p.doi ? `,\n  doi = {${p.doi}}` : ""}${p.status ? `,\n  note = {${p.status}}` : ""}\n}`;
  window.__cv = { data, pubs, esc, me, coverImg, apa, bib, $, copy };

  async function copy(button, text) {
    const label = button.textContent;
    try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Copy failed"; }
    setTimeout(() => { button.textContent = label; }, 1400);
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    const p = pubs.find((x) => x.id === b.dataset.id);
    if (p) copy(b, b.dataset.copy === "bib" ? bib(p) : apa(p));
  });

  /* Theme */
  const themeButton = $("#theme");
  function setTheme(name, save) {
    root.dataset.theme = name;
    if (themeButton) { themeButton.textContent = name === "dark" ? "Light" : "Dark"; themeButton.setAttribute("aria-label", `Switch to the ${name === "dark" ? "light" : "dark"} theme`); }
    $('meta[name="theme-color"]')?.setAttribute("content", name === "dark" ? "#0f1714" : "#f3f4ef");
    if (save) store.set("theme", name);
    document.dispatchEvent(new Event("themechange"));
  }
  setTheme(root.dataset.theme || "light");
  themeButton?.addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark", true));

  if (!$("#scene")) return; // the publication detail page needs only what is above

  /* Text bound to the CV data. The HTML already holds a copy, so nothing jumps. */
  $$("[data-bind]").forEach((el) => {
    const v = el.dataset.bind.split(".").reduce((o, k) => o?.[k], data);
    if (typeof v === "string" && v) el.textContent = v;
  });
  if (data.profile?.cvDownloadPath) $$("[data-cv]").forEach((a) => { a.href = data.profile.cvDownloadPath; a.download = data.profile.cvDownloadFilename || ""; });

  /* Logo of the funder, society, venue or journal named in a list item. The first match wins. Sources: assets/funder-logos/SOURCES.md and assets/academic-logos/SOURCES.md. */
  const mark = (src, alt) => `<span class="logo">${src ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">` : ""}</span>`;
  const LOGOS = [
    [/Museum and Library Services/, "funder-logos/imls.png", "Institute of Museum and Library Services"],
    [/National Research Foundation of Korea/, "funder-logos/nrf-korea.jpg", "National Research Foundation of Korea"],
    [/Alabama Commission on Higher Education/, "funder-logos/ache.png", "Alabama Commission on Higher Education"],
    [/^SEC /, "funder-logos/sec.png", "Southeastern Conference"],
    [/AIMS EduData/, "funder-logos/aims.png", "AIMS Collaboratory"],
    [/Microsoft Research/, "funder-logos/microsoft.svg", "Microsoft"],
    [/National Academy of Education/, "funder-logos/naed.jpg", "National Academy of Education"],
    [/Institute of Education Sciences/, "funder-logos/ies.png", "Institute of Education Sciences"],
    [/\bAERA\b|American Educational Research Association/, "affiliation-logos/aera.png", "AERA"],
    [/National Science Foundation/, "funder-logos/nsf.png", "National Science Foundation"],
    [/Charles Koch Foundation/, "funder-logos/charles-koch.svg", "Charles Koch Foundation"],
    [/Sony/, "funder-logos/sony.svg", "Sony"],
    [/Asmodee/, "funder-logos/asmodee.png", "Asmodee"],
    [/Spencer Foundation/, "funder-logos/spencer.png", "Spencer Foundation"],
    [/Russell Sage/, "funder-logos/russell-sage.svg", "Russell Sage Foundation"],
    [/RAAIS/, "funder-logos/raais.png", "RAAIS Foundation"],
    [/Sentient Foundation/, "funder-logos/sentient.svg", "Sentient Foundation"],
    [/William T\. Grant/, "academic-logos/wt-grant.webp", "William T. Grant Foundation"],
    [/CIRCLS/, "academic-logos/circls.webp", "CIRCLS"],
    [/iLRN|Immersive Learning Research Network/, "affiliation-logos/ilrn.png", "Immersive Learning Research Network"],
    [/ICOLSEI/, "academic-logos/icolsei.webp", "ICOLSEI 2026"],
    [/\bICER\b/, "academic-logos/icer.webp", "ICER"],
    [/APSCE|\bICCE\b/, "academic-logos/apsce.webp", "Asia-Pacific Society for Computers in Education"],
    [/Education(?:al)? Communications and Technology/, "affiliation-logos/aect.png", "AECT"],
    [/Society of the Learning Sciences/, "affiliation-logos/isls.png", "ISLS"],
    [/Behaviour & Information Technology/, "journal-covers/thumb/bit.webp", "Behaviour & Information Technology"],
    [/Computer-Supported Collaborative Learning/, "academic-logos/ijcscl.webp", "ijCSCL"],
    [/British Journal of Educational Technology/, "journal-covers/thumb/bjet.webp", "BJET"],
    [/Artificial Intelligence in Language Education/, "academic-logos/aile.webp", "Artificial Intelligence in Language Education"],
    [/Journal of Applied Instructional Design/, "journal-covers/thumb/jaid.webp", "Journal of Applied Instructional Design"],
    [/Florida State University/, "institution-logos/fsu-wordmark-gold.svg", "Florida State University"],
    [/University of Alabama|\bTide\b|Collaborative Arts Research Initiative/, "institution-logos/ua-capstone-a-crimson.svg", "The University of Alabama"],
  ];
  const logo = (text) => {
    const l = LOGOS.find(([re]) => re.test(text));
    return mark(l && `assets/${l[1]}`, l?.[2]);
  };
  const row = (k, main, extra = "", mark = "") => `<li>${mark}${k === null ? "" : `<span class="k">${k}</span>`}<div><strong>${main}</strong>${extra ? `<br><span class="d">${extra}</span>` : ""}</div></li>`;
  const link = (href, text) => href ? `<a href="${esc(href)}">${esc(text)}</a>` : esc(text);
  const stats = (list) => (list || []).map((s) => `<div><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`).join("");
  const month = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });

  put("fields", (data.focusAreas || []).map((f) => `<li>${esc(f)}</li>`).join(""));
  put("education", (data.appointmentsEducation || []).map((a) => row(esc(a.year), esc(a.title), esc(a.detail), mark(a.logo, a.logoAlt))).join(""));
  put("stats", stats(data.stats));
  put("mentoring", stats(data.mentoringMetrics));
  put("editorial", (data.editorialRoles || []).map((r) => row(null, `${esc(r.role)}, ${link(r.url, r.title)}`, esc(r.years), logo(r.title))).join(""));
  put("leadership", (data.leadershipRoles || []).map((r) => row(null, `${esc(r.role)}, ${link(r.url, r.title)}`, esc(r.years), logo(r.title))).join(""));
  put("honors", (data.honors || []).map((h) => {
    const y = (h.match(/\((\d{4}(?:\s*[-–]\s*\d{4})?)\)/) || [])[1] || "";
    return row(esc(y), esc(h.replace(/\s*\(\d{4}(?:\s*[-–]\s*\d{4})?\)/, "").replace(/\.$/, "")), "", logo(h));
  }).join(""));
  put("talks", (data.talks || []).map((t) => `<li>${logo(t.meta)}<div><strong>${esc(t.title)}</strong><br><span class="d">${esc(t.meta)}</span></div></li>`).join(""));
  put("affiliations", (data.affiliations || []).map((a) => row(null, link(a.url, a.name), "", logo(a.name))).join(""));

  /* Topics. A tag needs eight articles to count as a topic here. The scene reads this record too. */
  const TOPICS = { GenAI: ["Generative AI", "#2f7d6b"], "Teacher Ed": ["Teacher education", "#b8862f"], XR: ["Extended reality", "#3c6ea3"], STEM: ["STEM education", "#7b8f3a"], Review: ["Reviews and syntheses", "#6b7280"], "Game-Based": ["Game-based learning", "#b4533c"], Analytics: ["Learning analytics", "#2d8a9b"], Autism: ["Autism", "#8a5a94"], "Higher Ed": ["Higher education", "#a3683f"] };
  const count = (tag) => pubs.filter((p) => p.tags.includes(tag)).length;
  const topics = Object.entries(TOPICS).map(([tag, [label, color]]) => ({ tag, label, color, count: count(tag) })).filter((t) => t.count >= 8);
  const colorOf = (p) => topics.find((t) => p.tags.includes(t.tag))?.color || "#6b7280";
  window.__cv.record = { topics, pages: pubs.map((p) => ({ ...p, color: colorOf(p) })) };
  put("topics-pick", topics.map((t) => `<li><button type="button" data-topic="${esc(t.tag)}" style="--c:${t.color}">${esc(t.label)} <b>${t.count}</b></button></li>`).join(""));
  const perYear = Object.entries(pubs.reduce((o, p) => ({ ...o, [p.year]: (o[p.year] || 0) + 1 }), {}));
  const most = Math.max(...perYear.map(([, n]) => n));
  put("yearchart", perYear.map(([y, n]) => `<li><div class="bar" style="--v:${n / most}"><span>${n}</span></div><span class="y">${esc(y)}</span></li>`).join(""));
  put("yearnote", `${pubs.length} articles, ${esc(perYear[0][0])} to ${esc(perYear.at(-1)[0])}.${root.classList.contains("scene-on") ? " Each page is one article. Select a page to open its record." : ""}`);

  /* Lists that open with a few items */
  const open = { news: false, pubs: false, projects: false };
  const state = { q: "", tag: "", cat: "" };
  function more(name, total, short, noun) {
    const b = $(`[data-more="${name}"]`);
    b.parentElement.hidden = total <= short;
    b.textContent = open[name] ? "Show fewer" : `Show all ${total} ${noun}`;
    b.setAttribute("aria-expanded", String(open[name]));
  }
  function news() {
    const list = data.news || [];
    put("news", (open.news ? list : list.slice(0, 5)).map((n) => row(esc(month(n.date)), `<span style="font-weight:400">${esc(n.text).replace(/https:\/\/doi\.org\/[^\s<]*[^\s<.,;)]/g, '<a href="$&">$&</a>')}</span>`, esc(n.type))).join(""));
    more("news", list.length, 5, "updates");
  }
  function publications() {
    const q = state.q.trim().toLowerCase();
    const list = pubs.filter((p) => (!state.tag || p.tags.includes(state.tag)) && (!q || `${p.title} ${p.authors} ${p.venue} ${p.year}`.toLowerCase().includes(q)));
    put("pubs", (open.pubs ? list : list.slice(0, 8)).map((p) => `
      <li>${coverImg(p.venue)}<div>
        <p class="t"><a href="publication.html?id=${encodeURIComponent(p.id)}">${esc(p.title)}</a></p>
        <p class="a">${me(p.authors)}</p>
        <p class="v"><i>${esc(p.venue)}</i>, ${esc(p.year)}${p.status ? `. ${esc(p.status)}` : ""}${metrics(p.venue)}</p>
        <p class="act">${p.dead ? `<span>DOI ${esc(p.doi)}</span>` : p.link ? `<a href="${esc(p.link)}" aria-label="${p.doi ? "DOI" : "Source"} for ${esc(p.title)}">${p.doi ? "DOI" : "Source"}</a>` : ""}<button type="button" data-copy="apa" data-id="${esc(p.id)}" aria-label="Copy citation for ${esc(p.title)}">Copy citation</button><button type="button" data-copy="bib" data-id="${esc(p.id)}" aria-label="Copy BibTeX for ${esc(p.title)}">BibTeX</button></p>
      </div></li>`).join(""));
    $("#count").textContent = list.length === pubs.length ? `${pubs.length} journal articles` : `${list.length} of ${pubs.length} journal articles`;
    more("pubs", list.length, 8, "articles");
  }
  $("#tag").insertAdjacentHTML("beforeend", [...new Set(pubs.flatMap((p) => p.tags))].sort().map((t) => `<option>${esc(t)}</option>`).join(""));
  $("#q").addEventListener("input", (e) => { state.q = e.target.value; publications(); });
  $("#tag").addEventListener("change", (e) => { state.tag = e.target.value; publications(); });

  const chapters = data.bookChapters || [], working = data.workingPapers || [];
  $('[data-n="chapters"]').textContent = `(${chapters.length})`;
  $('[data-n="working"]').textContent = `(${working.length})`;
  put("chapters", chapters.map((c) => `
      <li>${coverTag(bookCover(c))}<div>
        <p class="t">${link(url(c.link), c.title)}</p>
        <p class="a">${me(c.authors)}</p>
        <p class="v">${c.bookTitle ? `In <i>${esc(c.bookTitle)}</i>, ${esc(c.year)}. ${esc(c.publisher)}` : `${esc(c.venue)}, ${esc(c.year)}`}${c.status ? `. ${esc(c.status)}` : ""}</p>
      </div></li>`).join(""));
  put("working", [...new Set(working.map((w) => w.bucket))].map((b) => `<h3 style="margin-top:1rem">${esc(b)}</h3><ul class="rows">${working.filter((w) => w.bucket === b).map((w) => `<li style="grid-template-columns:1fr"><div><strong>${esc(w.title)}</strong><br><span class="d">${me(w.authors)} ${[w.venue, w.type, w.status].filter(Boolean).map(esc).join(". ")}</span></div></li>`).join("")}</ul>`).join(""));

  /* Projects. These two are shown under Learning games, so this list leaves them out. */
  const shownAsGames = new Set(["ethobot-vr", "reboot-seoul-2050"]);
  const privateRepos = new Set(["TeachPlay"]);
  const offline = new Set(["https://thecrimsonthread.vercel.app"]); // TODO: returned 404 on 2026-12-25, add the new address when there is one
  const cats = window.__cvProjects?.categories || [];
  const projects = (window.__cvProjects?.projects || []).filter((p) => !shownAsGames.has(p.name));
  const thumb = (src) => src.replace(/project-images\/(.+)\.\w+$/, "project-images/thumb/$1.webp");
  function projectList() {
    const list = projects.filter((p) => !state.cat || p.category === state.cat);
    put("projects", (open.projects ? list : list.slice(0, 9)).map((p) => {
      const repo = privateRepos.has(p.name) ? "" : url(p.repo), live = offline.has(p.live) ? "" : url(p.live);
      return `<li><img src="${esc(thumb(p.portfolioImage || p.thumb))}" alt="${esc(p.imageAlt || "")}" width="640" height="400" loading="lazy" decoding="async"><h3>${esc(p.title)}</h3><p>${esc(p.summary)}</p>${live || repo ? `<p class="links">${live ? `<a href="${esc(live)}" aria-label="Open ${esc(p.title)}">Open</a>` : ""}${repo ? `<a href="${esc(repo)}" aria-label="Source code of ${esc(p.title)}">Source code</a>` : ""}</p>` : ""}</li>`;
    }).join(""));
    more("projects", list.length, 9, "projects");
    $$('[data-list="cats"] button').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cat === state.cat)));
  }
  put("cats", [{ id: "", label: "All" }, ...cats].map((c) => `<button type="button" data-cat="${esc(c.id)}">${esc(c.label)}</button>`).join(""));
  $('[data-list="cats"]').addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { state.cat = b.dataset.cat; projectList(); } });
  $$("[data-more]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.more;
    open[k] = !open[k];
    ({ news, pubs: publications, projects: projectList })[k]();
    if (!open[k]) b.scrollIntoView({ block: "center" });
  }));
  news(); publications(); projectList();

  /* Choosing a topic lists its articles. Pointing at one lights its pages in the scene. */
  const picker = $('[data-list="topics-pick"]'), focusTopic = (e) => dispatchEvent(new CustomEvent("topicfocus", { detail: e?.target.closest("[data-topic]")?.dataset.topic || "" }));
  ["pointerover", "focusin"].forEach((n) => picker.addEventListener(n, focusTopic));
  ["pointerleave", "focusout"].forEach((n) => picker.addEventListener(n, () => focusTopic()));
  picker.addEventListener("click", (e) => {
    const b = e.target.closest("[data-topic]");
    if (!b) return;
    state.tag = $("#tag").value = b.dataset.topic; open.pubs = true; publications();
    $("#articles").scrollIntoView(); $("#tag").focus({ preventScroll: true });
  });

  /* Funding */
  const grant = (g) => {
    const parts = String(g.meta || "").split(" | ");
    return `<li>${logo(`${g.title} | ${g.meta || ""}`)}<span class="t">${esc(g.title)}</span><span class="amt">${esc(g.amount || "")}</span><span class="m">${parts.map(esc).join("<br>")}</span></li>`;
  };
  put("funded", (data.grants?.funded || []).map(grant).join(""));
  put("pending", (data.grants?.pending || []).map(grant).join(""));
  $('[data-n="pending"]').textContent = `(${data.grants?.pending?.length || 0})`;
  const gp = data.grantPortfolio;
  if (gp) put("grantsum", `$${num(gp.fundedTotal)} across ${num(gp.fundedCount)} awards. $${num(gp.pendingTotal)} requested in ${num(gp.pendingCount)} pending proposals.`);

  /* Teaching */
  const design = window.__cvTeachingDesign || {}, focus = design.courseFocus || {};
  const developed = (data.teaching?.developedCourses || []).map((c) => ({ ...c, ...(design.universityCourses || []).find((u) => u.code === c.code), status: "Developed at Alabama", year: c.terms }));
  const course = (c) => `<li>${c.image ? `<img src="${esc(c.image)}" alt="${esc(c.imageAlt)}" width="960" height="600" loading="lazy" decoding="async">` : ""}<h3>${esc(c.title)}</h3><p>${esc([c.code !== "IN DEVELOPMENT" && c.code, c.status, c.year].filter(Boolean).join(", "))}</p><p>${esc(c.summary)}</p>${c.detail ? `<details><summary>Course details</summary><p>${esc(c.detail)}</p></details>` : ""}${url(c.url) ? `<p class="links"><a href="${esc(c.url)}" aria-label="Open the course ${esc(c.title)}">Open the course</a></p>` : c.access ? `<p>Access: ${esc(c.access)}</p>` : ""}</li>`;
  put("courses", [...(design.openCourses || []), ...developed, ...(design.plannedCourses || [])].map(course).join(""));
  put("taught", (data.teaching?.courseHistory || []).map((c) => row(esc(c.code), esc(c.title), `${esc(focus[c.code] || "")}${focus[c.code] ? "<br>" : ""}${c.appointments.map((a) => esc(`${a.role}, ${a.terms}`)).join("; ")}. ${esc(c.institution)}`, logo(c.institution))).join(""));
  if (data.generatedAt) put("updated", `CV data updated ${new Date(data.generatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`);

  /* Citation figures load when the section is near. */
  async function analytics() {
    let a;
    try { a = await (await fetch("assets/research-analytics.json", { cache: "no-cache" })).json(); } catch { return; }
    const s = a.summary || {}, years = (a.annualCitations || []).filter((y) => y.citations > 0), top = Math.max(1, ...years.map((y) => y.citations));
    const same = (v) => String(v).toLowerCase().replace(/[^a-z0-9]/g, "");
    const best = (a.topCitedWorks || []).map((w) => ({ w, p: pubs.find((p) => same(p.title) === same(w.title) || (p.doi && p.doi === doiOf(w.url || ""))) })).filter(({ p }) => p?.doi && !p.dead).slice(0, 6);
    put("picks", best.map(({ w, p }) => `<li style="--c:${colorOf(p)}">
      <p class="from">${coverImg(p.venue)}<span>${esc(p.venue)}, ${esc(p.year)}</span></p>
      <div><p class="t"><a href="publication.html?id=${encodeURIComponent(p.id)}">${esc(p.title)}</a></p><p class="a">${me(p.authors)}</p></div>
      <p class="foot-row"><span>${num(w.citations)} citations</span><a href="https://doi.org/${esc(p.doi)}">doi.org/${esc(p.doi)}</a></p></li>`).join(""));
    put("scholar", stats([["Citations", s.totalCitations], ["h-index", s.hIndex], ["i10-index", s.i10Index], [`Citations ${String(s.sinceLabel || "").toLowerCase()}`, s.sinceYearCitations]].filter(([, v]) => v).map(([label, v]) => ({ label, value: num(v) }))));
    put("chart", years.map((y) => `<li><div class="bar" style="--v:${y.citations / top}"><span>${num(y.citations)}</span></div><span class="y">${y.year}</span></li>`).join(""));
    put("cited", (a.topCitedWorks || []).map((w) => row(num(w.citations), link(url(w.url), w.title), `${esc(w.source || "")}, ${esc(w.year)}`)).join(""));
    const names = (a.coauthorNetwork?.nodes || []).filter((n) => n.group === "coauthor").sort((x, y) => y.works - x.works).slice(0, 16);
    put("coauthors", names.map((n) => row(`${num(n.works)} works`, esc(n.label), esc(n.institution || ""))).join(""));
    put("topics", (a.topicCluster || []).slice(0, 10).map((t) => row(null, esc(t.label), `${num(t.count)} works`)).join(""));
    put("venues", (a.sourceDistribution?.topSources || []).slice(0, 10).map((v) => row(null, esc(v.name), `${num(v.count)} works`)).join(""));
    const pop = a.fieldBenchmark?.populations || [];
    put("benchmark", `<p>OpenAlex authors with at least ${num(a.fieldBenchmark?.activeMinWorks || 0)} works on the same topic. OpenAlex counts differ from Google Scholar.</p><ul class="rows" style="margin-top:1rem">${pop.map((p) => row(null, esc(p.topic), `${num(p.activeCount)} active authors. ${p.metrics.map((m) => `${esc(m.label)}: ${num(m.me)} (median ${num(m.median)}, top ${esc(m.topPercent)}%)`).join("; ")}`)).join("")}</ul>`);
    const src = $("[data-bind-analytics]");
    if (src && a.generatedAt) src.textContent = `Totals from Google Scholar. Co-authors, topics and venues from OpenAlex. Updated ${new Date(a.generatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.`;
  }
  const once = new IntersectionObserver(([e]) => { if (e.isIntersecting) { once.disconnect(); analytics(); } }, { rootMargin: "1200px" });
  once.observe($("#publications"));

  /* Navigation */
  const nav = $("#nav"), menu = $("#menu");
  const toggle = (v) => { nav.classList.toggle("open", v); menu.setAttribute("aria-expanded", String(v)); menu.textContent = v ? "Close" : "Menu"; };
  menu.addEventListener("click", () => toggle(!nav.classList.contains("open")));
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) toggle(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && nav.classList.contains("open")) { toggle(false); menu.focus(); } });
  const links = $$('a[href^="#"]', nav), marks = links.map((a) => $(a.getAttribute("href")));
  const spy = () => {
    let on = -1;
    marks.forEach((m, i) => { if (m.getBoundingClientRect().top < innerHeight * 0.4) on = i; });
    links.forEach((a, i) => i === on ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"));
  };

  /* Stills viewer */
  const viewer = $("#viewer"), pic = $("img", viewer), cap = $("#viewer-c");
  let set = [], at = 0;
  const show = () => { const b = set[at], alt = $("img", b).alt; pic.src = b.dataset.still; pic.alt = alt; cap.textContent = `${alt}. ${at + 1} of ${set.length}.`; };
  const view = (b) => { set = $$("[data-still]", b.closest(".stills")); at = set.indexOf(b); show(); viewer.showModal(); };
  const step = (n) => { at = (at + n + set.length) % set.length; show(); };
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-still]"); if (b) view(b); });
  viewer.addEventListener("click", (e) => { if (e.target === viewer || e.target.closest("[data-close]")) viewer.close(); const s = e.target.closest("[data-step]"); if (s) step(Number(s.dataset.step)); });
  viewer.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); });

  /* 3D scene */
  const canvas = $("#scene"), motion = $("#motion");
  const flat = () => { root.className = "no-scene"; motion.textContent = "3D on"; motion.setAttribute("aria-label", "Turn 3D on"); };
  motion.setAttribute("aria-label", "Turn 3D off");
  if (!root.classList.contains("scene-on")) flat();
  motion.addEventListener("click", () => { store.set("scene", root.classList.contains("scene-on") ? "off" : "on"); scrollTo(0, 0); location.reload(); });
  let queued = false;
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; spy(); }); } }, { passive: true });
  spy();
  if (root.classList.contains("scene-on")) {
    addEventListener("scenefail", flat);
    addEventListener("scenepick", (e) => { location.href = `publication.html?id=${encodeURIComponent(pubs[e.detail.page].id)}`; });
    // The still image matches the first frame, so the scene can wait.
    // It starts with the first movement of the visitor. Larger screens also start it after three seconds.
    const files = ["./assets/scene/record.js", "./assets/scene/stage.js", "./assets/vendor/three/three.module.min.js", "./assets/vendor/three/three.core.min.js"];
    const signs = ["pointermove", "pointerdown", "touchstart", "wheel", "scroll", "keydown"];
    let begun = false;
    const boot = () => {
      if (begun) return;
      begun = true;
      signs.forEach((n) => removeEventListener(n, boot));
      import(files[0]).then((m) => m.start(canvas)).then(() => root.classList.add("live")).catch((err) => { console.warn("3D scene unavailable:", err); flat(); });
    };
    const ready = () => {
      files.forEach((href) => document.head.append(Object.assign(document.createElement("link"), { rel: "modulepreload", href })));
      signs.forEach((n) => addEventListener(n, boot, { passive: true }));
      if (scrollY > 0) boot(); else if (innerWidth > 750) setTimeout(boot, 3000);
    };
    if (document.readyState === "complete") ready(); else addEventListener("load", ready);
  }
})();
