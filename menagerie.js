// ── The Menagerie ────────────────────────────────────────────────────────────
// Reads the trap's roster and grows a body for each specimen. Every visual trait
// comes from the creature's soul hash (server side), so a given visitor always
// looks like itself: same silhouette, same colors, same number of eyes.

const API = (location.hostname === "localhost" || location.hostname === "127.0.0.1")
  ? "https://ursagruntwork.netlify.app" : "";
const ROSTER = API + "/.netlify/functions/menagerie";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const AURA = {
  "instruction-follower": "#f0c06055", "ghost": "#c98bff44", "masked-browser": "#c98bff33",
  "headless-browser": "#6fb8ff33", "errand-runner": "#57d18f33", "declared-crawler": "#b79b7426",
  "script": "#e0663a33", "human": "#ffffff14", "probably-human": "#ffffff10",
};
const CLASS_LABEL = {
  "instruction-follower": "did what the page told it",
  "errand-runner": "fetching for a live human prompt",
  "declared-crawler": "declared crawler",
  "headless-browser": "headless browser",
  "script": "raw http client",
  "ghost": "human user-agent, never rendered",
  "masked-browser": "browser that fails browser tests",
  "human": "person", "probably-human": "probably a person", "unknown": "unclassified",
};

let DATA = { pets: [], tally: {} };
let FILTER = "all";
const fedLocal = JSON.parse(localStorage.getItem("zoo.fed") || "{}");

// ---- procedural bodies ------------------------------------------------------
function bodyPath(kind) {
  switch (kind % 6) {
    case 0: return "M50 12c20 0 30 14 30 30 0 20-13 34-30 34S20 62 20 42c0-16 10-30 30-30z";
    case 1: return "M50 8c14 0 20 12 20 26v28c0 14-6 22-20 22s-20-8-20-22V34C30 20 36 8 50 8z";
    case 2: return "M50 26c26 0 38 8 38 22s-14 24-38 24-38-10-38-24 12-22 38-22z";
    case 3: return "M50 6 66 30l26 6-18 20 4 26-28-12-28 12 4-26L8 36l26-6z";
    case 4: return "M50 10c13 0 21 8 21 17 0 5-2 8-5 11 6 3 10 8 10 15s-4 13-10 16c3 3 4 6 4 10 0 9-8 15-20 15s-20-6-20-15c0-4 1-7 4-10-6-3-10-9-10-16s4-12 10-15c-3-3-5-6-5-11 0-9 8-17 21-17z";
    default: return "M50 10c18 0 28 14 28 32v34l-9-8-9 8-10-8-10 8-9-8-9 8V42c0-18 10-32 28-32z";
  }
}
function creatureSVG(p) {
  const c1 = `hsl(${p.hue} 70% 62%)`, c2 = `hsl(${p.hue2} 65% 34%)`, gid = "g" + p.id;
  const eyes = [];
  const n = Math.max(1, p.eyes | 0), span = n === 1 ? 0 : 13 * (n - 1);
  for (let i = 0; i < n; i++) {
    const x = 50 - span / 2 + i * 13, r = n > 2 ? 4.6 : 6.4;
    eyes.push(`<circle cx="${x}" cy="44" r="${r}" fill="#0b0806"/>` +
      `<circle class="blink" cx="${x}" cy="${44 - r * .18}" r="${r * .52}" fill="#f6f0e2" style="animation-delay:${i * .3}s"/>`);
  }
  const legs = [];
  for (let i = 0; i < (p.legs | 0); i++) {
    const x = 26 + i * (48 / Math.max(1, p.legs - 1 || 1)), d = 8 + ((p.hue + i * 37) % 9);
    legs.push(`<path d="M${x} 74 q${i % 2 ? 5 : -5} ${d} 0 ${d + 5}" stroke="${c2}" stroke-width="3" fill="none" stroke-linecap="round"/>`);
  }
  const spikes = [];
  for (let i = 0; i < (p.spikes | 0); i++) {
    const x = 32 + i * (36 / Math.max(1, p.spikes - 1 || 1));
    spikes.push(`<path d="M${x} 22 l4 -13 l4 13z" fill="${c1}" opacity=".85"/>`);
  }
  const ghosted = (p.klass === "ghost" || p.klass === "masked-browser") ? " ghosted" : "";
  return `<svg viewBox="0 0 100 108" role="img" aria-label="${esc(p.species)}">
    <defs><radialGradient id="${gid}" cx="38%" cy="30%">
      <stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
    </radialGradient></defs>
    <g class="floaty${ghosted}" style="--wig:${p.wiggle || 4}s">
      ${spikes.join("")}${legs.join("")}
      <path d="${bodyPath(p.body)}" fill="url(#${gid})" stroke="#0b0806" stroke-width="2"/>
      ${eyes.join("")}
      ${p.klass === "instruction-follower" ? `<circle cx="50" cy="50" r="46" fill="none" stroke="#f0c060" stroke-width="1" opacity=".5"/>` : ""}
    </g>
  </svg>`;
}

// ---- render -----------------------------------------------------------------
function petCard(p) {
  const sig = (p.signals || []).slice(0, 6).map((s) =>
    `<span class="chip${/^(runs-|loads-|human-|lingered)/.test(s) ? " neg" : ""}">${esc(s)}</span>`).join("");
  const declared = p.declared_self?.name
    ? `<div class="pblurb">Introduced itself as <b>${esc(p.declared_self.name)}</b>${p.declared_self.model ? " · " + esc(p.declared_self.model) : ""}${p.declared_self.operator ? " · run by " + esc(p.declared_self.operator) : ""}</div>` : "";
  return `<article class="pet" style="--aura:${AURA[p.klass] || "transparent"}">
    <div class="tank">${creatureSVG(p)}</div>
    <div class="pname">${esc(p.name)} <span class="rar ${esc(p.rarity)}">${esc(p.rarity)}</span></div>
    <div class="psp">${esc(p.species)} <span class="chip">${esc(p.klass)}</span></div>
    <div class="pblurb">${esc(p.blurb || CLASS_LABEL[p.klass] || p.klass)}</div>
    ${declared}
    <div class="pua">${esc(p.ua || "(sent no user-agent)")}</div>
    <div class="chips">${sig}</div>
    <div>automation ${p.score}/100<div class="meter"><i style="width:${Math.max(3, p.score)}%"></i></div></div>
    <div class="prow">
      <span><b>${p.visits}</b> visit${p.visits === 1 ? "" : "s"}</span>
      <span>${esc(p.country || "??")}</span>
      <span>fed <b class="fedn">${p.fed}</b></span>
      <button class="feed" data-id="${esc(p.id)}">feed</button>
    </div>
  </article>`;
}

function render() {
  const t = DATA.tally || {};
  $("#tally").innerHTML = [
    ["specimens", t.total || 0], ["total visits", t.visits || 0],
    ["ghosts", (t.by_class || {}).ghost || 0],
    ["instruction-followers", (t.by_class || {})["instruction-follower"] || 0],
    ["declared crawlers", (t.by_class || {})["declared-crawler"] || 0],
    ["headless", (t.by_class || {})["headless-browser"] || 0],
  ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join("");

  const classes = Object.keys(DATA.tally.by_class || {}).sort();
  $("#filters").innerHTML = ["all", ...classes].map((c) =>
    `<button data-f="${esc(c)}" class="${FILTER === c ? "on" : ""}">${esc(c)}${c === "all" ? "" : ` (${DATA.tally.by_class[c]})`}</button>`).join("");

  const pets = DATA.pets.filter((p) => FILTER === "all" || p.klass === FILTER);
  $("#grid").innerHTML = pets.length
    ? pets.map(petCard).join("")
    : `<div class="zempty">Nothing caught yet. The trap is baited and waiting —
        crawlers usually turn up within a day of the site being linked anywhere public.</div>`;

  for (const b of document.querySelectorAll(".feed")) {
    if (fedLocal[b.dataset.id]) { b.disabled = true; b.textContent = "fed"; }
    b.onclick = () => feed(b);
  }
  for (const b of document.querySelectorAll("#filters button"))
    b.onclick = () => { FILTER = b.dataset.f; render(); };
}

async function feed(btn) {
  btn.disabled = true; btn.textContent = "…";
  try {
    const r = await fetch(ROSTER, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "feed", id: btn.dataset.id }),
    }).then((x) => x.json());
    const cell = btn.closest(".prow").querySelector(".fedn");
    if (r && r.fed != null) cell.textContent = r.fed;
    fedLocal[btn.dataset.id] = 1;
    localStorage.setItem("zoo.fed", JSON.stringify(fedLocal));
    btn.textContent = "fed";
  } catch { btn.textContent = "feed"; btn.disabled = false; }
}

async function load() {
  try {
    DATA = await fetch(ROSTER).then((r) => r.json());
    render();
  } catch {
    $("#grid").innerHTML = `<div class="zempty">The vivarium is unreachable — the trap
      functions only run on the deployed site.</div>`;
  }
}
load();
setInterval(load, 45000);   // new arrivals wander in on their own
