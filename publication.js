// One journal article: abstract, citation, DOI. The id in the address comes from the DOI or the title.
(async () => {
  "use strict";
  const { pubs, esc, me, coverImg, apa, $ } = window.__cv;
  const root = $("#publication");
  const id = new URLSearchParams(location.search).get("id") || "";
  const p = pubs.find((x) => x.id === id) || pubs.find((x) => x.alias === id.replace(/^\d{4}-/, ""));
  if (!p) {
    root.innerHTML = '<h1>Publication not found</h1><p>This address does not match a record in the current CV. The record may have moved after its DOI was assigned.</p><p><a class="btn" href="index.html#publications">See all publications</a></p>';
    return;
  }
  if (p.id !== id) history.replaceState(null, "", `?id=${encodeURIComponent(p.id)}${location.hash}`); // old title-based address
  document.title = `${p.title} | Dr. Jewoong Moon`;
  const waiting = /in press|accepted|revision|resubmit/i.test(p.status || "");
  const none = waiting ? "The abstract will be added after the article is published and indexed." : "No abstract is stored for this record.";
  root.innerHTML = `
    <div class="record-head">${coverImg(p.venue)}<div>
      <h1>${esc(p.title)}</h1>
      <p class="a">${me(p.authors)}</p>
      <p class="v"><i>${esc(p.venue)}</i>, ${esc(p.year)}${p.status ? `. ${esc(p.status)}` : ""}</p>
    </div></div>
    <p class="acts">${p.link && !p.dead ? `<a class="btn" href="${esc(p.link)}">Journal page</a>` : ""}<button class="btn quiet" type="button" data-copy="apa" data-id="${esc(p.id)}">Copy citation</button><button class="btn quiet" type="button" data-copy="bib" data-id="${esc(p.id)}">Copy BibTeX</button></p>
    <h2>Abstract</h2><p id="abstract">${p.doi ? "Loading the abstract." : none}</p>
    <h2>Citation</h2><p class="cite">${me(apa(p))}</p>
    ${p.doi ? `<h2>DOI</h2><p class="cite">${p.dead ? esc(p.doi) : `<a href="https://doi.org/${esc(p.doi)}">https://doi.org/${esc(p.doi)}</a>`}</p>` : ""}
    ${(p.tags || []).length ? `<h2>Topics</h2><p>${p.tags.map(esc).join(", ")}</p>` : ""}`;
  if (!p.doi) return;
  let text = "";
  try {
    const all = await (await fetch("assets/publication-abstracts.json")).json();
    text = (all[p.doi] || all[p.doi.toLowerCase()])?.abstract || "";
  } catch { /* the fallback line is shown */ }
  $("#abstract").textContent = text || none;
})();
