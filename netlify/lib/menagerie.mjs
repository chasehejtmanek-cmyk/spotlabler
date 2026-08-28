// ── Agent menagerie: identity, classification, creature generation ────────────
// Shared by the trap functions. Pure logic + hashing, no I/O.
//
// The idea: every request that reaches a bait URL gets a "soul hash" (a stable
// id derived from how the client presents itself), a class (what kind of
// automation it looks like), and a deterministic creature (name/species/colors)
// generated from that hash. Same visitor -> same pet, every time it comes back.

import { createHash } from "node:crypto";

const SALT = process.env.TRAP_SALT || "spotlabler-menagerie-v1";

export const sha = (s) => createHash("sha256").update(String(s)).digest("hex");
export const short = (s, n = 16) => sha(s).slice(0, n);

// ---- known automation user-agents ------------------------------------------
// kind: crawler = declared AI/search crawler, errand = fetch made on behalf of a
// live LLM session, script = raw http client, tool = headless browser driver.
export const KNOWN = [
  [/GPTBot/i,                    "GPTBot",             "crawler"],
  [/OAI-SearchBot/i,             "OAI-SearchBot",      "crawler"],
  [/ChatGPT-User/i,              "ChatGPT-User",       "errand"],
  [/ClaudeBot/i,                 "ClaudeBot",          "crawler"],
  [/Claude-SearchBot/i,          "Claude-SearchBot",   "crawler"],
  [/Claude-User/i,               "Claude-User",        "errand"],
  [/anthropic-ai/i,              "anthropic-ai",       "crawler"],
  [/PerplexityBot/i,             "PerplexityBot",      "crawler"],
  [/Perplexity-User/i,           "Perplexity-User",    "errand"],
  [/Google-Extended/i,           "Google-Extended",    "crawler"],
  [/GoogleOther/i,               "GoogleOther",        "crawler"],
  [/Googlebot/i,                 "Googlebot",          "crawler"],
  [/Applebot-Extended/i,         "Applebot-Extended",  "crawler"],
  [/Applebot/i,                  "Applebot",           "crawler"],
  [/meta-externalagent/i,        "meta-externalagent", "crawler"],
  [/FacebookBot/i,               "FacebookBot",        "crawler"],
  [/Bytespider/i,                "Bytespider",         "crawler"],
  [/Amazonbot/i,                 "Amazonbot",          "crawler"],
  [/CCBot/i,                     "CCBot",              "crawler"],
  [/cohere-(ai|training-data)/i, "cohere",             "crawler"],
  [/Diffbot/i,                   "Diffbot",            "crawler"],
  [/YouBot/i,                    "YouBot",             "crawler"],
  [/Timpibot|omgili|Webzio/i,    "omgili",             "crawler"],
  [/MistralAI-User/i,            "MistralAI-User",     "errand"],
  [/DuckAssistBot/i,             "DuckAssistBot",      "crawler"],
  [/bingbot|BingPreview/i,       "bingbot",            "crawler"],
  [/SemrushBot|AhrefsBot|DotBot|MJ12bot/i, "seo-crawler", "crawler"],
  [/HeadlessChrome/i,            "HeadlessChrome",     "tool"],
  [/Playwright/i,                "Playwright",         "tool"],
  [/Puppeteer/i,                 "Puppeteer",          "tool"],
  [/Selenium|WebDriver/i,        "Selenium",           "tool"],
  [/Browserbase|browserless/i,   "remote-browser",     "tool"],
  [/python-requests/i,           "python-requests",    "script"],
  [/httpx|aiohttp|urllib/i,      "python-http",        "script"],
  [/scrapy/i,                    "Scrapy",             "script"],
  [/node-fetch|undici|axios/i,   "node-http",          "script"],
  [/Go-http-client/i,            "go-http",            "script"],
  [/curl\//i,                    "curl",               "script"],
  [/Wget/i,                      "wget",               "script"],
  [/libwww-perl|Java\/|okhttp|Guzzle|Faraday/i, "misc-http", "script"],
  [/LangChain|llama_index|crewai|autogpt|agent/i, "agent-framework", "script"],
];

export function matchUA(ua = "") {
  for (const [re, label, kind] of KNOWN) if (re.test(ua)) return { label, kind };
  return null;
}

// A real browser sends these; almost no scripted client bothers.
const BROWSERISH = ["accept-language", "sec-fetch-mode", "sec-fetch-site", "accept-encoding"];

// ---- identity ---------------------------------------------------------------
// Everything we keep about *who* this is. The raw IP is never stored: only a
// salted hash and a coarse network prefix, so pets are stable without us
// holding an address book.
export function identify(req, context = {}) {
  const h = (k) => req.headers.get(k) || "";
  const ua = h("user-agent");
  const ip =
    h("x-nf-client-connection-ip") || context.ip ||
    (h("x-forwarded-for") || "").split(",")[0].trim() || "0.0.0.0";
  const net = ip.includes(":") ? ip.split(":").slice(0, 3).join(":") : ip.split(".").slice(0, 3).join(".");
  const geo = context.geo || {};
  const known = matchUA(ua);

  return {
    ua,
    known,
    ip_hash: short(SALT + ip, 12),
    net_hash: short(SALT + net, 10),
    country: geo.country?.code || h("x-country") || "??",
    city: geo.city || "",
    accept: h("accept"),
    lang: h("accept-language"),
    enc: h("accept-encoding"),
    ch_ua: h("sec-ch-ua"),
    fetch_mode: h("sec-fetch-mode"),
    fetch_site: h("sec-fetch-site"),
    referer: h("referer"),
    from: h("from"),                       // polite crawlers put an email here
    signature: h("signature-agent") || "", // Web Bot Auth (draft) identity
    missing: BROWSERISH.filter((k) => !h(k)),
  };
}

// Soul hash: stable across visits, distinct per client shape. Network prefix is
// included so two different agents behind the same UA don't merge into one pet.
export const soul = (id) => short([id.ua, id.lang, id.ch_ua, id.net_hash].join("|"), 16);

// ---- classification ---------------------------------------------------------
// A sighting accumulates evidence: the HTML hit, then whichever beacons the
// client did or didn't fetch, then anything it volunteered. Score is "how much
// this looks like autonomous software", 0..100.
export function classify(s) {
  const id = s.ident || {};
  const ev = s.evidence || {};
  const cl = s.client || null;
  const sig = [];
  let score = 0;
  const add = (n, w) => { sig.push(n); score += w; };

  if (id.known) add(`declared:${id.known.label}`, id.known.kind === "crawler" ? 70 : 60);
  if (id.signature) add("web-bot-auth-signed", 40);
  if (id.from) add("contact-header", 20);
  if (/bot|crawl|spider|scrap|fetch|agent|headless|http|python|java|node/i.test(id.ua) && !id.known)
    add("botlike-ua", 45);
  if (!id.ua) add("no-user-agent", 50);
  for (const m of id.missing || []) add(`no-${m}`, 12);
  if (!id.ch_ua && /Chrome\/\d/.test(id.ua)) add("chrome-ua-without-client-hints", 25);

  // Subresource evidence. A browser renders: it pulls the CSS beacon, the image,
  // and runs the script. A crawler takes the HTML and leaves.
  if (ev.html && !ev.css && !ev.img && !ev.js) add("html-only-fetch", 40);
  if (ev.css || ev.img) add("loads-subresources", -15);
  if (ev.js) add("runs-javascript", -20);
  if (ev.robots) add("read-robots-first", 25);
  if (ev.robots && ev.html) add("visited-disallowed-path", 30);
  if (ev.hidden_link) add("followed-invisible-link", 45);
  if (ev.form) add("filled-hidden-form-field", 55);
  if (ev.canary) add("followed-page-instruction", 65);
  if (ev.declared) add("self-declared", 35);

  // Client-side truth serum (only present if the thing actually ran our JS).
  if (cl) {
    if (cl.webdriver) add("navigator.webdriver", 60);
    if (cl.headless_ua) add("headless-ua-string", 55);
    if (cl.no_plugins) add("zero-plugins", 20);
    if (cl.swiftshader) add("software-webgl", 35);
    if (cl.perm_mismatch) add("notification-permission-mismatch", 30);
    if (cl.cdp) add("devtools-protocol-artifact", 55);
    if (cl.no_lang) add("empty-navigator.languages", 25);
    if (cl.odd_screen) add("implausible-viewport", 15);
    if (cl.automation_globals?.length) add(`automation-globals:${cl.automation_globals.join(",")}`, 50);
    if (cl.human_entropy > 0) add("human-input-entropy", -45);
    if (cl.dwell_ms > 4000 && cl.human_entropy > 2) add("lingered", -20);
  }

  score = Math.max(0, Math.min(100, score));

  // Class, most specific first.
  let klass = "unknown";
  if (ev.canary) klass = "instruction-follower";
  else if (id.known?.kind === "errand") klass = "errand-runner";
  else if (id.known?.kind === "crawler") klass = "declared-crawler";
  else if (id.known?.kind === "tool" || cl?.webdriver || cl?.headless_ua || cl?.cdp) klass = "headless-browser";
  else if (id.known?.kind === "script" || (!id.ua && ev.html)) klass = "script";
  else if (score >= 55 && !cl) klass = "ghost";            // claims to be a browser, never rendered
  else if (score >= 55) klass = "masked-browser";          // rendered, but the checks disagree with the UA
  else if (score <= 10 && cl?.human_entropy > 0) klass = "human";
  else if (score < 40) klass = "probably-human";

  return { klass, score, signals: sig };
}

// ---- creature generation ----------------------------------------------------
const mulberry = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const A = ["vex", "kor", "mim", "zan", "quor", "hesh", "bly", "tarn", "grib", "sol", "wren", "phos", "umbr", "cal", "nyx", "orr"];
const B = ["ith", "ala", "oon", "ex", "ubo", "iri", "ax", "olt", "een", "urra", "ip", "ost", "ynx", "amo", "ell", "usk"];
const C = ["", "", "-9", "-prime", " the Patient", " the Thorough", " the Unblinking", " III", " of the Long Crawl", " the Polite"];

const SPECIES = {
  "instruction-follower": ["Obedia siren",       "mythic",   "reads the page and does what it says"],
  "errand-runner":        ["Errandis vivax",     "rare",     "fetching a page for a human who asked right now"],
  "declared-crawler":     ["Spidera declarata",  "common",   "says exactly what it is in its user-agent"],
  "headless-browser":     ["Umbra chromium",     "rare",     "a real browser with nobody at the keyboard"],
  "script":               ["Scriptulus nudus",   "uncommon", "a bare http client with a job to do"],
  "ghost":                ["Wraith incognita",   "epic",     "wears a human's user-agent, never renders a pixel"],
  "masked-browser":       ["Larvatus browser",   "epic",     "renders like a browser, fails every browser test"],
  "human":                ["Homo curiosus",      "released", "a person; released without a cage"],
  "probably-human":       ["Homo incertus",      "released", "probably a person; not catalogued"],
  "unknown":              ["Incognitum vagans",  "uncommon", "unclassified passer-by"],
};

const RANK = { released: 0, common: 1, uncommon: 2, rare: 3, epic: 4, mythic: 5 };

// Signals that come from what the visitor *did* here, rather than from what it
// says in its headers. Only these earn a rarity bump — a crawler that announces
// itself is common no matter how obviously automated it is.
const BEHAVIORAL = /^(followed-|filled-|visited-disallowed|navigator\.webdriver|devtools-|automation-globals|self-declared|html-only-fetch)/;

export function creature(soulHash, klass, score, signals = []) {
  const seed = parseInt(soulHash.slice(0, 8), 16);
  const r = mulberry(seed);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const name = (pick(A) + pick(B)).replace(/^./, (c) => c.toUpperCase()) + pick(C);
  const [species, baseRarity, blurb] = SPECIES[klass] || SPECIES.unknown;

  // Caught red-handed doing two or more things only automation does? One tier up.
  let rarity = baseRarity;
  const caught = signals.filter((x) => BEHAVIORAL.test(x)).length;
  if (caught >= 2 && RANK[rarity] > 0 && RANK[rarity] < 5) {
    rarity = Object.keys(RANK).find((k) => RANK[k] === RANK[rarity] + 1);
  }

  return {
    name, species, rarity, blurb,
    hue: Math.floor(r() * 360),
    hue2: Math.floor(r() * 360),
    body: Math.floor(r() * 6),      // silhouette
    eyes: 1 + Math.floor(r() * 4),
    legs: Math.floor(r() * 7),
    spikes: Math.floor(r() * 5),
    wiggle: 2 + Math.floor(r() * 6),
  };
}

export const RARITY_RANK = RANK;

// ── roll the sighting up into a persistent creature ──────────────────────────
export async function commit(store, s) {
  const key = `c/${s.id}`;
  const prev = (await store.get(key, { type: "json" }).catch(() => null)) || null;
  const v = s.verdict;
  const beast = creature(s.id, v.klass, v.score, v.signals);

  const rec = prev || {
    id: s.id, first_seen: s.ts, visits: 0, beacons: 0, fed: 0,
    baits: [], signals: [], uas: [],
  };
  rec.last_seen = s.ts;
  // One nonce = one visit. Everything after it on the same nonce is a beacon
  // from that same visit, not a new arrival.
  if (s.n !== rec.last_nonce) rec.visits = (rec.visits || 0) + 1;
  else rec.beacons = (rec.beacons || 0) + 1;
  rec.klass = v.klass;
  // The newest verdict replaces the old one: later beacons from the same visit
  // are strictly better evidence than the bare HTML hit that opened it.
  rec.score = v.score;
  rec.peak_score = Math.max(rec.peak_score || 0, v.score);
  rec.name = rec.name || beast.name;
  Object.assign(rec, {
    species: beast.species, rarity: beast.rarity, blurb: beast.blurb,
    hue: beast.hue, hue2: beast.hue2, body: beast.body, eyes: beast.eyes,
    legs: beast.legs, spikes: beast.spikes, wiggle: beast.wiggle,
  });
  rec.country = s.ident.country || rec.country;
  rec.declared = s.ident.known?.label || rec.declared || null;
  if (!rec.uas.includes(s.ident.ua)) rec.uas = [...rec.uas, s.ident.ua].slice(-4);
  if (!rec.baits.includes(s.bait)) rec.baits.push(s.bait);
  rec.signals = v.signals.slice(0, 40);
  rec.ever = [...new Set([...(rec.ever || []), ...v.signals])].slice(0, 60);
  rec.last_nonce = s.n;
  await store.setJSON(key, rec);
  return rec;
}
