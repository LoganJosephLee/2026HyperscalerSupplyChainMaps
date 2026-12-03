/* Learning map. Reads window.MAP_DATA (data/map.js, written by `hscm learn`).
   The 3D building (map3d.js) and the floor directory are two views of the same
   data; the company drawer, search and tours drive both. */
(function () {
  "use strict";

  const data = window.MAP_DATA;
  if (!data) {
    document.getElementById("floors").innerHTML =
      '<p class="empty">The map data is missing. Run <code>hscm learn</code> to build <code>site/data/map.js</code>.</p>';
    return;
  }

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmtDate = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
  };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const wide = () => window.matchMedia("(min-width: 1000px)").matches;

  const nodes = new Map(data.nodes.map((n) => [n.id, n]));
  // Plain #names only: some hosts pass nothing else through the URL.
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const bySlug = new Map(data.nodes.map((n) => [slug(n.ref), n]));
  const layers = new Map(data.layers.map((l) => [l.key, l]));
  const mainLayers = data.layers.filter((l) => !l.side);
  const floorNo = new Map(mainLayers.map((l, i) => [l.key, mainLayers.length - i]));
  const edgesOf = new Map(data.nodes.map((n) => [n.id, []]));
  for (const e of data.edges) {
    edgesOf.get(e.source)?.push(e);
    edgesOf.get(e.target)?.push(e);
  }
  const relLabel = (r) => data.meta.relationship_labels[r] || r;
  const typeLabel = (t) => data.meta.source_types[t] || t;
  const M3 = window.Map3D;
  const CATS = M3 ? M3.CATEGORIES : [];
  const catOf = (rel) => (M3 ? M3.catOf(rel) : "goods");
  const catInfo = Object.fromEntries(CATS.map((c) => [c.key, c]));
  const maxDeg = Math.max(...data.nodes.map((n) => n.degree));
  let tour = null, step = 0; // the guided tour in progress, if any

  // --- header, method, glossary -------------------------------------------
  const m = data.meta;
  $("counts").textContent = `${m.company_count} companies, ${m.relationship_count} connections and ${m.citation_count} quoted sources.`;
  $("stamp").textContent =
    `${m.citation_count} quoted sources: ${m.citations_by_type.sec_filing} from SEC filings, ${m.citations_by_type.company} from company announcements, ` +
    `${m.citations_by_type.press} from news reports` +
    (m.citations_by_type.records ? ` and ${m.citations_by_type.records} from shipping records. ` : ". ") +
    `Newest source: ${fmtDate(m.newest_source_date)}. SEC filings read up to ${fmtDate(m.sec_data_as_of)}. Map rebuilt ${fmtDate(m.built)}.`;

  const KIND_TEXT = {
    sec_filing: "A report the company filed with the US Securities and Exchange Commission. Companies can be penalised for misstatements in these, which makes them the strongest source here.",
    company: "A press release or official blog post from one of the companies in the deal.",
    press: "Reporting by a news organisation or trade publication. Where the companies have not confirmed a deal themselves, it is marked as reported, not confirmed.",
    records: "Customs and shipping records gathered by a trade-data company. The companies did not announce these, so the connection is marked as reported, not confirmed.",
  };
  $("source-kinds").innerHTML = Object.keys(m.source_types)
    .map((t) => `<dt><span class="badge ${t}">${esc(typeLabel(t))}</span></dt><dd>${esc(KIND_TEXT[t])}</dd>`)
    .join("");
  $("glossary").innerHTML = data.glossary
    .map((g) => `<div><dt>${esc(g.term)}</dt><dd>${esc(g.definition)}</dd></div>`)
    .join("");

  // --- floor directory -------------------------------------------------------
  const membersOf = (key) =>
    data.nodes.filter((n) => n.layer === key).sort((a, b) => b.degree - a.degree || a.name.localeCompare(b.name));
  const tenantHtml = (n) => {
    const w = Math.max(2.5, (n.degree / maxDeg) * 100).toFixed(1);
    const major = n.degree >= 10 ? " is-major" : "";
    const makes = (n.makes || []).slice(0, 2);
    return `<li><button type="button" class="tenant${major}" data-id="${esc(n.id)}" style="--w:${w}%"
      aria-label="${esc(n.name)}: ${esc(makes.join("; "))}. ${plural(n.degree, "cited connection", "cited connections")}">
      <span class="t-name">${esc(n.name)}</span><span class="t-n" aria-hidden="true">${n.degree}</span>
      <span class="t-makes" aria-hidden="true">${makes.map((m) => `<span>${esc(m)}</span>`).join("")}</span></button></li>`;
  };
  $("floors").innerHTML = mainLayers
    .map((l) => {
      const members = membersOf(l.key);
      return `
      <section class="floor" id="dir-${esc(l.key)}" aria-labelledby="fl-${esc(l.key)}">
        <div class="floor-head">
          <span class="floor-num" aria-hidden="true">${floorNo.get(l.key)}</span>
          <div>
            <h3 id="fl-${esc(l.key)}"><span class="visually-hidden">Floor ${floorNo.get(l.key)}: </span>${esc(l.label)}</h3>
            <p>${esc(l.blurb)}</p>
            <button type="button" class="floor-show" data-floor="${esc(l.key)}">Show this floor in 3D</button>
          </div>
        </div>
        <ul class="tenants" aria-label="${esc(l.label)}: ${plural(members.length, "company", "companies")}">${members.map(tenantHtml).join("")}</ul>
      </section>`;
    })
    .join("");
  $("annex").innerHTML = data.layers
    .filter((l) => l.side)
    .map((l) => `
      <section class="annex-group" aria-labelledby="ax-${esc(l.key)}">
        <h4 id="ax-${esc(l.key)}">${esc(l.label)}</h4>
        <p>${esc(l.blurb)}</p>
        <ul class="tenants">${membersOf(l.key).map(tenantHtml).join("")}</ul>
      </section>`)
    .join("");

  const tenantEl = (id) => document.querySelector(`.tenant[data-id="${CSS.escape(id)}"]`);
  function markTenants(id, linkedIds) {
    document.querySelectorAll(".tenant.is-focus, .tenant.is-linked").forEach((c) => c.classList.remove("is-focus", "is-linked"));
    if (!id) return;
    tenantEl(id)?.classList.add("is-focus");
    for (const other of linkedIds) tenantEl(other)?.classList.add("is-linked");
  }

  // --- the 3D map --------------------------------------------------------------------
  const stage = $("stage");
  let map = null;
  const hint = $("map-hint");
  let toastTimer = 0, lastToast = 0;
  const hooks = {
    onSelect: (id, { edgeId } = {}) => openCompany(id, { fromMap: true, edgeId }),
    onClear: () => closeCompany({ fromMap: true }),
    onFloor: (info) => {
      $("map-status").hidden = !info;
      document.body.classList.toggle("floor-focus", !!info);
      if (info || (!tour && $("drawer").hidden)) {
        document.body.classList.toggle("map-focus", !!info);
        updateInsets();
      }
      if (info) {
        $("map-status-text").textContent = info.floor
          ? `Floor ${info.floor}, ${info.label}: ${plural(info.count, "company", "companies")}`
          : `${info.label}: ${plural(info.count, "company", "companies")}`;
      }
    },
    onInteract: () => hint.classList.add("is-gone"),
    onWheelHint: () => {
      const now = Date.now();
      if (now - lastToast < 5000) return;
      lastToast = now;
      const t = $("map-toast");
      t.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => (t.hidden = true), 1800);
    },
  };
  try {
    map = M3 ? M3.mount($("map3d"), data, hooks) : null;
  } catch (err) {
    console.error(err);
    map = null;
  }
  if (!map) {
    document.body.classList.add("no-3d");
    $("no3d").hidden = false;
  }
  if (window.matchMedia("(pointer: coarse)").matches) {
    document.body.classList.add("is-touch");
    hint.textContent = "Tap a company or a floor name. Use Turn and zoom to move around the building.";
  }

  // Tell the map which parts of the stage are covered by text and controls, so
  // it centres the building in the space that is left.
  function updateInsets() {
    if (!map) return;
    const focus = document.body.classList.contains("map-focus");
    const s = stage.getBoundingClientRect();
    let left = 0, right = 0, top = 0, bottom = 0;
    if (stage.classList.contains("is-immersive")) {
      top = 70; bottom = 120; left = s.width < 600 ? 84 : 110;
    } else if (wide()) {
      if (!focus) left = Math.max(0, $("hero-copy").getBoundingClientRect().right - s.left);
      if (!$("drawer").hidden) right = $("drawer").offsetWidth;
      top = 36;
      bottom = tour ? $("tourbar").offsetHeight + 40 : 70;
    } else {
      left = s.width < 600 ? 84 : 110; // room for the floor names
      top = 64;
      bottom = 116;
    }
    map.setInsets({ left, right, top, bottom });
  }
  window.addEventListener("resize", () => { updateInsets(); });
  updateInsets();

  // Legend: one toggle per kind of deal.
  if (map) {
    $("legend").innerHTML =
      `<span class="legend-title" id="legend-title">Deals</span>` +
      CATS.map((c) => `<button type="button" class="legend-item" data-cat="${c.key}" aria-pressed="true" style="--c:${c.color}"${c.dashed ? " data-dashed" : ""}>
        <span class="key-line" aria-hidden="true"></span><span>${esc(c.label)}</span></button>`).join("") +
      `<span class="legend-rival"><span class="ring-key" aria-hidden="true"></span>Grey rings: its competitors</span>`;
    $("legend").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-cat]");
      if (!b) return;
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(on));
      map.setCategory(b.dataset.cat, on);
    });
    $("zoom-in").addEventListener("click", () => map.zoom(1));
    $("zoom-out").addEventListener("click", () => map.zoom(-1));
    $("reset-view").addEventListener("click", () => {
      endTour();
      closeCompany({ fromMap: false });
      map.resetView();
    });
    $("map-status-clear").addEventListener("click", () => map.resetView());
    $("explore").addEventListener("click", () => setImmersive(!stage.classList.contains("is-immersive")));
  }
  function setImmersive(on) {
    stage.classList.toggle("is-immersive", on);
    document.body.classList.toggle("immersive", on);
    $("explore").setAttribute("aria-pressed", String(on));
    $("explore").textContent = on ? "Done" : "Turn and zoom";
    map && map.setImmersive(on);
    updateInsets();
  }
  function revealMap() {
    if (!map) return;
    const r = stage.getBoundingClientRect();
    const seen = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    if (seen < r.height * 0.8) stage.scrollIntoView({ behavior: "smooth", block: wide() ? "start" : "center" });
  }

  // --- the company drawer ------------------------------------------------------------------
  let focusId = null;

  function citeHtml(c) {
    const v = c.verified || {};
    const checked =
      v.status === "found"
        ? `Checked: ${esc(v.method)}${v.checked ? ", " + fmtDate(v.checked) : ""}.`
        : v.status === "unchecked"
        ? "Not yet checked against the live page."
        : `Last check: ${esc(String(v.status || "").replace("_", " "))}${v.checked ? ", " + fmtDate(v.checked) : ""}.`;
    return `<div class="cite">
      ${c.context ? `<p class="context">${esc(c.context)}</p>` : ""}
      <blockquote>${esc(c.quote)}</blockquote>
      <p class="src"><span class="badge ${esc(c.type)}">${esc(typeLabel(c.type))}</span>
        ${esc(c.publisher)}${c.date ? ", " + fmtDate(c.date) : ""}.
        <a href="${esc(c.url)}" target="_blank" rel="noopener">Open the source</a></p>
      ${c.note ? `<p class="checked">Correction: ${esc(c.note)}</p>` : ""}
      <p class="checked${v.status === "found" ? "" : " warn"}">${checked}</p>
    </div>`;
  }

  // --- the company panel: what it makes, who it deals with, who it competes with ---
  // Business ties, read from the company's own side of each deal.
  const TIE_GROUPS = [
    { rels: ["supplies", "manufactures_for", "licenses_to"], out: "Sells to", in: "Buys from", cat: "goods" },
    { rels: ["leases_capacity_to"], out: "Rents capacity to", in: "Rents capacity from", cat: "capacity" },
    { rels: ["invests_in"], out: "Invests in", in: "Backed by", cat: "money" },
    { rels: ["finances"], out: "Lends to or finances", in: "Financed by", cat: "money" },
    { rels: ["acquires"], out: "Agreed to buy", in: "Agreed to be bought by", cat: "money" },
    { rels: ["partners_with"], out: "Partners with", in: "Partners with", cat: "partner" },
    { rels: ["unclear"], out: "Other ties", in: "Other ties", cat: "partner" },
  ];
  const GROUP_ORDER = [
    "Sells to", "Rents capacity to", "Buys from", "Rents capacity from", "Invests in", "Lends to or finances",
    "Agreed to buy", "Backed by", "Financed by", "Agreed to be bought by", "Partners with", "Other ties",
  ];
  const TIE_LIMIT = 6;
  const competition = new Map((data.competition || []).map((c) => [c.id, c]));
  const listJoin = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const keyLine = (cat) =>
    cat ? `<span class="key-line" style="--c:${cat.color}"${cat.dashed ? " data-dashed" : ""} aria-hidden="true"></span>` : "";

  function tieGroups(id) {
    const groups = new Map();
    for (const e of edgesOf.get(id) || []) {
      const out = e.source === id;
      const other = nodes.get(out ? e.target : e.source);
      for (const d of e.deals) {
        const g = TIE_GROUPS.find((t) => t.rels.includes(d.relationship)) || TIE_GROUPS[TIE_GROUPS.length - 1];
        const label = out ? g.out : g.in;
        if (!groups.has(label)) groups.set(label, { label, cat: g.cat, byOther: new Map() });
        const byOther = groups.get(label).byOther;
        if (!byOther.has(other.id)) byOther.set(other.id, { edge: e, other, deals: [] });
        byOther.get(other.id).deals.push(d);
      }
    }
    for (const g of groups.values()) {
      g.rows = [...g.byOther.values()].sort((a, b) => b.other.degree - a.other.degree || a.other.name.localeCompare(b.other.name));
    }
    return GROUP_ORDER.filter((l) => groups.has(l)).map((l) => groups.get(l));
  }

  function sourceBody(cites, confirmed = true) {
    const types = [...new Set(cites.map((c) => c.type))];
    const badges =
      types.map((tp) => `<span class="badge ${tp}">${esc(typeLabel(tp))}</span>`).join("") +
      (confirmed ? "" : `<span class="badge unconfirmed">Reported, not confirmed by the companies</span>`);
    return `<div class="src-body"><div class="badges">${badges}</div>${cites.map(citeHtml).join("")}</div>`;
  }

  const capFirst = (t) => (/^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t);
  // Each deal adds a line saying what changes hands, and its size on a line of its own.
  // A size is left out when the description already states its numbers.
  function dealLines(deals) {
    const whats = deals.map((d) => capFirst(d.what || ""));
    const lines = [];
    deals.forEach((d, i) => {
      const w = whats[i];
      const lw = w.toLowerCase();
      const inOther = whats.some((o, j) => j !== i && o.length > w.length && o.toLowerCase().includes(lw));
      if (w && !inOther && !lines.some((l) => l.what && l.text === w)) lines.push({ what: true, text: w });
      const nums = (d.amount || "").match(/\d+(?:\.\d+)?/g) || [];
      const said = d.amount && (w.includes(d.amount) || (nums.length && nums.every((x) => w.includes(x))));
      if (d.amount && !said && !lines.some((l) => !l.what && l.text === d.amount)) lines.push({ what: false, text: d.amount });
    });
    return lines;
  }

  function tieRow({ edge, other, deals }, targetEdge) {
    const isTarget = targetEdge && edge.id === targetEdge;
    const confirmed = deals.some((d) => d.confirmed);
    const cites = deals.flatMap((d) => d.evidence);
    const lines = dealLines(deals)
      .map((l) => `<p class="${l.what ? "tie-what" : "tie-amount"}">${esc(l.what ? l.text : capFirst(l.text))}</p>`)
      .join("");
    return `<li class="tie${isTarget ? " is-target" : ""}">
      <div class="tie-head">
        <button type="button" class="who" data-id="${esc(other.id)}">${esc(other.name)}</button>
        ${confirmed ? "" : `<span class="flag">Reported</span>`}
        <details class="src"${isTarget ? " open" : ""}><summary>${cites.length > 1 ? `${cites.length} sources` : "Source"}</summary>${sourceBody(cites, confirmed)}</details>
      </div>
      ${lines}
    </li>`;
  }

  function tiesHtml(n, targetEdge) {
    const groups = tieGroups(n.id);
    if (!groups.length) return `<p class="none">No cited source names a company it does business with yet.</p>`;
    return groups
      .map((g) => {
        const rows = g.rows.map((r) => tieRow(r, targetEdge));
        const showAll = rows.length <= TIE_LIMIT + 1 || (targetEdge && g.rows.some((r) => r.edge.id === targetEdge));
        const shown = showAll ? rows : rows.slice(0, TIE_LIMIT);
        const rest = showAll ? "" : `<template>${rows.slice(TIE_LIMIT).join("")}</template>
          <button type="button" class="more" data-more>Show all ${rows.length}</button>`;
        return `<section class="tie-group">
          <h4>${keyLine(catInfo[g.cat])}<span>${esc(g.label)}</span><span class="n">${g.rows.length}</span></h4>
          <ul class="ties">${shown.join("")}</ul>${rest}
        </section>`;
      })
      .join("");
  }

  function rivalsHtml(n) {
    const rivals = n.rivals || [];
    if (!rivals.length) {
      const same = floorNo.has(n.layer) ? "on the same floor" : "in the same group";
      return `<p class="none">No source on this map names a competitor for ${esc(n.name)} yet. Companies ${same} do the same kind of work; they are listed above.</p>`;
    }
    const chips = rivals
      .map((r) => nodes.get(r.id))
      .sort((a, b) => b.degree - a.degree || a.name.localeCompare(b.name))
      .map((o) => `<button type="button" class="chip who" data-id="${esc(o.id)}">${esc(o.name)}</button>`)
      .join("");
    const entries = [...new Set(rivals.flatMap((r) => r.sources))].map((sid) => competition.get(sid)).filter(Boolean);
    const srcs = entries
      .map((c) => {
        const names = (ids) => ids.map((m) => nodes.get(m).name);
        const others = names(c.members.filter((m) => m !== n.id));
        const claim = c.named_by
          ? c.named_by === n.id
            ? `${n.name} names ${listJoin(others)} as competitors.`
            : `${nodes.get(c.named_by).name} names ${n.name} as a competitor.`
          : `Named together as rivals: ${listJoin(names(c.members))}.`;
        return `<div class="rival-src"><p class="rival-claim">${esc(claim)}</p>${sourceBody(c.evidence)}</div>`;
      })
      .join("");
    return `<div class="chips">${chips}</div>
      <details class="src src-block"><summary>Sources for these competitors</summary>${srcs}</details>`;
  }

  // Name, ticker and SEC status. Only a company known to file reports gets a line about
  // the SEC, with a link to its filings when its SEC number (CIK) is on record.
  function legalHtml(n) {
    const parts = [];
    if (n.legal_name && n.legal_name.toLowerCase() !== n.name.toLowerCase()) parts.push(esc(n.legal_name) + ".");
    if (n.ticker) parts.push("Ticker " + esc(n.ticker) + ".");
    if (n.files_with_sec) {
      parts.push(n.cik
        ? `Files reports with the SEC: <a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&amp;CIK=${String(n.cik).padStart(10, "0")}" rel="noopener">see its filings on EDGAR</a>.`
        : "Files reports with the SEC.");
    }
    return parts.length ? `<p class="legal">${parts.join(" ")}</p>` : "";
  }

  function panelHtml(n, targetEdge) {
    const layer = layers.get(n.layer);
    const fl = floorNo.get(n.layer);
    const mine = edgesOf.get(n.id) || [];
    const rivalIds = new Set((n.rivals || []).map((r) => r.id));
    const mates = data.nodes
      .filter((m) => m.layer === n.layer && m.id !== n.id)
      .sort((a, b) => b.degree - a.degree || a.name.localeCompare(b.name));
    const makesSources = [n.about, ...(n.makes_evidence || [])].filter(Boolean);
    const anySecLabel = mine.some((e) => e.deals.some((d) => d.what_is_label));
    const stats = [
      plural(n.degree, "connection", "connections") + " on this map",
      rivalIds.size ? plural(rivalIds.size, "named competitor", "named competitors") : null,
    ].filter(Boolean).join(", ");
    return `
      <p class="layer-tag">${fl ? `Floor ${fl} of ${mainLayers.length}: ` : ""}${esc(layer ? layer.label : n.layer)}</p>
      <h2 id="drawer-title">${esc(n.name)}</h2>
      <p class="summary">${esc(n.summary)}</p>
      <p class="stats">${esc(stats)}.</p>
      ${map ? `<p class="drawer-tools"><button type="button" class="link-button" id="drawer-locate">See it on the 3D map</button></p>` : ""}

      <section class="panel-block makes-block" aria-labelledby="pb-makes">
        <h3 id="pb-makes">What it makes or sells</h3>
        <ul class="makes">${n.makes.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>
        ${makesSources.length
          ? `<details class="src src-block"><summary>Sources for this description</summary><div class="src-body">${makesSources.map(citeHtml).join("")}</div></details>`
          : `<p class="src-note">Backed by its cited deals below.</p>`}
      </section>

      <section class="panel-block where-block" aria-labelledby="pb-where">
        <h3 id="pb-where">Where it sits in the chain</h3>
        <p class="where-floor">${fl ? `<span class="where-num">${fl}</span>` : ""}<span><strong>${esc(layer ? layer.label : "")}.</strong> ${esc(layer ? layer.blurb : "")}</span></p>
        ${mates.length ? `<p class="mates-label">${fl ? "Also on this floor" : "Also in this group"}</p><div class="chips chips-quiet">${mates
          .map((m) => `<button type="button" class="chip who${rivalIds.has(m.id) ? " is-rival" : ""}" data-id="${esc(m.id)}">${esc(m.name)}</button>`)
          .join("")}</div>` : ""}
      </section>

      <section class="panel-block" aria-labelledby="pb-ties">
        <h3 id="pb-ties">Who it does business with</h3>
        ${tiesHtml(n, targetEdge)}
      </section>

      <section class="panel-block" aria-labelledby="pb-rivals">
        <h3 id="pb-rivals">Who it competes with</h3>
        ${rivalsHtml(n)}
      </section>

      ${legalHtml(n)}
      ${anySecLabel ? `<p class="label-note">For relationships found in SEC filings, the short description is a summary written by the extraction model. The quote in its source is the evidence.</p>` : ""}`;
  }

  function openCompany(id, { pushHash = true, fromMap = false, edgeId = null } = {}) {
    const n = nodes.get(id);
    if (!n) return;
    endTour({ keepFocus: true });
    focusId = id;
    const mine = edgesOf.get(id) || [];
    const linked = mine.map((e) => (e.source === id ? e.target : e.source));
    markTenants(id, linked);
    $("drawer-body").innerHTML = panelHtml(n, edgeId);
    const drawer = $("drawer");
    drawer.hidden = false;
    document.body.classList.add("drawer-open", "map-focus");
    updateInsets();
    if (map) {
      if (edgeId) {
        const e = data.edges.find((x) => x.id === edgeId);
        if (e) map.showPair(e.source, e.target, e.id);
      } else map.select(id);
    }
    $("drawer-locate")?.addEventListener("click", revealMap);
    const target = drawer.querySelector(".tie.is-target");
    if (target) target.scrollIntoView({ block: "center" });
    else drawer.scrollTop = 0;
    if (!fromMap) $("drawer-close").focus({ preventScroll: true });
    if (pushHash) history.replaceState(null, "", `#c-${slug(n.ref)}`);
  }

  function closeCompany({ fromMap = false } = {}) {
    if ($("drawer").hidden && !focusId) return;
    $("drawer").hidden = true;
    document.body.classList.remove("drawer-open");
    if (!tour) document.body.classList.remove("map-focus");
    focusId = null;
    markTenants(null);
    updateInsets();
    if (map && !fromMap) map.clear();
    history.replaceState(null, "", location.pathname + location.search);
  }

  document.addEventListener("click", (ev) => {
    const target = ev.target.closest("[data-id]");
    if (target && !target.closest(".m3-labels")) {
      ev.preventDefault();
      openCompany(target.dataset.id);
      return;
    }
    const fl = ev.target.closest("[data-floor]");
    if (fl && map) {
      closeCompany();
      endTour();
      revealMap();
      map.focusFloor(fl.dataset.floor);
    }
  });
  $("drawer-close").addEventListener("click", () => closeCompany());
  $("drawer-body").addEventListener("click", (ev) => {
    const more = ev.target.closest("[data-more]");
    if (!more) return;
    const tpl = more.previousElementSibling;
    const list = tpl && tpl.previousElementSibling;
    if (tpl && tpl.tagName === "TEMPLATE" && list) list.append(tpl.content.cloneNode(true));
    tpl && tpl.remove();
    more.remove();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    if (stage.classList.contains("is-immersive") && $("drawer").hidden) setImmersive(false);
    else if (!$("tourbar").hidden) endTour();
    else if (!$("drawer").hidden) closeCompany();
    else if (map) map.clear({ notify: false });
  });

  // --- search ------------------------------------------------------------------------------
  const norm = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
  function matches(q) {
    const k = norm(q);
    if (!k) return [];
    const scored = [];
    for (const n of data.nodes) {
      const fields = [n.name, n.legal_name, n.ticker, n.ref].filter(Boolean).map(norm);
      let best = Infinity;
      for (const f of fields) {
        if (f === k) best = Math.min(best, 0);
        else if (f.startsWith(k)) best = Math.min(best, 1);
        else if (f.split(" ").some((w) => w.startsWith(k))) best = Math.min(best, 2);
        else if (f.includes(k)) best = Math.min(best, 3);
      }
      if (best < Infinity) scored.push([best, -n.degree, n]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return scored.slice(0, 8).map((s) => s[2]);
  }
  const input = $("search"), suggest = $("suggest");
  let hits = [], active = -1;
  function renderSuggest() {
    if (!hits.length) {
      suggest.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      return;
    }
    suggest.innerHTML = hits
      .map((n, i) => {
        const where = floorNo.has(n.layer) ? `Floor ${floorNo.get(n.layer)}, ${layers.get(n.layer).label}` : layers.get(n.layer)?.label || "";
        return `<li role="option" id="sg-${i}" data-pick="${esc(n.id)}" aria-selected="${i === active}"><strong>${esc(n.name)}</strong><span>${esc(where)}</span></li>`;
      })
      .join("");
    suggest.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (active >= 0) input.setAttribute("aria-activedescendant", `sg-${active}`);
    else input.removeAttribute("aria-activedescendant");
  }
  function pickHit(n) {
    if (!n) return;
    hits = [];
    active = -1;
    renderSuggest();
    input.value = n.name;
    input.blur();
    revealMap();
    openCompany(n.id);
  }
  input.addEventListener("input", () => {
    hits = matches(input.value);
    active = hits.length ? 0 : -1;
    renderSuggest();
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" && hits.length) { ev.preventDefault(); active = (active + 1) % hits.length; renderSuggest(); }
    else if (ev.key === "ArrowUp" && hits.length) { ev.preventDefault(); active = (active - 1 + hits.length) % hits.length; renderSuggest(); }
    else if (ev.key === "Escape") { hits = []; renderSuggest(); }
  });
  input.addEventListener("blur", () => setTimeout(() => { hits = []; renderSuggest(); }, 150));
  suggest.addEventListener("pointerdown", (ev) => {
    const li = ev.target.closest("[data-pick]");
    if (li) { ev.preventDefault(); pickHit(nodes.get(li.dataset.pick)); }
  });
  $("search-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    pickHit(hits[active] || matches(input.value)[0]);
  });

  // --- tours ---------------------------------------------------------------------------------
  $("tour-list").innerHTML = data.tours
    .map((t) => `<button type="button" class="tour-card" data-tour="${esc(t.id)}">
      <strong>${esc(t.title)}</strong><span>${esc(t.intro)}</span><em>${plural(t.steps.length, "stop", "stops")}</em></button>`)
    .join("");
  document.querySelectorAll("[data-tour]").forEach((b) => b.addEventListener("click", () => startTour(b.dataset.tour)));

  const edgeById = new Map(data.edges.map((e) => [e.id, e]));
  function startTour(id) {
    tour = data.tours.find((t) => t.id === id);
    if (!tour) return;
    $("drawer").hidden = true;
    document.body.classList.remove("drawer-open");
    document.body.classList.add("map-focus", "touring");
    focusId = null;
    step = 0;
    $("tourbar").hidden = false;
    history.replaceState(null, "", `#tour-${id}`);
    revealMap();
    showStep();
  }
  function showStep() {
    const s = tour.steps[step];
    const edge = edgeById.get(s.edge);
    $("tour-progress").textContent = `${tour.title}, stop ${step + 1} of ${tour.steps.length}`;
    $("tour-title").textContent = `${nodes.get(s.from_id).name} and ${nodes.get(s.to_id).name}`;
    $("tour-text").textContent = s.text;
    $("tour-cites").innerHTML = edge.deals.flatMap((d) => d.evidence).map(citeHtml).join("");
    $("tour-source").open = false;
    $("tour-prev").disabled = step === 0;
    $("tour-next").textContent = step === tour.steps.length - 1 ? "Finish" : "Next";
    updateInsets();
    markTenants(s.from_id, [s.to_id]);
    tenantEl(s.to_id)?.classList.add("is-focus");
    if (map) map.showPair(s.from_id, s.to_id, s.edge);
    else tenantEl(s.from_id)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function endTour({ keepFocus = false } = {}) {
    if (!tour) return;
    tour = null;
    $("tourbar").hidden = true;
    document.body.classList.remove("touring");
    if (!keepFocus) {
      document.body.classList.remove("map-focus");
      markTenants(null);
      updateInsets();
      map && map.clear();
      history.replaceState(null, "", location.pathname + location.search);
    }
  }
  $("tour-prev").addEventListener("click", () => { if (step > 0) { step--; showStep(); } });
  $("tour-next").addEventListener("click", () => {
    if (step < tour.steps.length - 1) { step++; showStep(); } else endTour();
  });
  $("tour-exit").addEventListener("click", () => endTour());

  // --- deep links ------------------------------------------------------------------------------
  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h.startsWith("c-")) {
      const n = bySlug.get(h.slice(2));
      if (n && n.id !== focusId) openCompany(n.id, { pushHash: false });
    } else if (h.startsWith("tour-") && (!tour || tour.id !== h.slice(5))) {
      startTour(h.slice(5));
    }
  }
  window.addEventListener("hashchange", route);
  setTimeout(route, 50);
})();
