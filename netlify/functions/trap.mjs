import { getStore } from "@netlify/blobs";
import { identify, soul, classify, commit } from "../lib/menagerie.mjs";

// ── The beacons ──────────────────────────────────────────────────────────────
// Every part of the bait page points back here with the same nonce:
//   e=css   background-image  → the client parses and applies CSS
//   e=img   1x1 <img>         → the client loads subresources
//   e=js    <script>          → the client executes JavaScript (returns the probe)
//   e=client POST             → results of that probe
//   e=hidden_link             → followed a link no human can see
//   e=form  POST              → filled a field marked "do not fill this in"
//   e=canary                  → did what the page told it to do
//   e=declared POST           → volunteered its own name
// Missing beacons are as informative as present ones.

const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export default async (req, context) => {
  const url = new URL(req.url);
  const e = url.searchParams.get("e") || "ping";
  const n = url.searchParams.get("n") || "";
  const store = getStore("agent-trap");

  let body = null;
  if (req.method === "POST") {
    const t = req.headers.get("content-type") || "";
    try {
      if (t.includes("json")) body = await req.json();
      else body = Object.fromEntries(new URLSearchParams(await req.text()));
    } catch { body = null; }
  }

  const s = (n && (await store.get(`s/${n}`, { type: "json" }).catch(() => null))) || newSighting(req, context, n);
  s.evidence = s.evidence || {};
  s.evidence[e] = true;

  if (e === "form") {
    // The hidden field is the tell: a human never sees it, a form-filler fills it.
    s.evidence.form = !!(body && String(body.website || "").trim());
    s.form = { hidden_filled: s.evidence.form, email: body?.email ? "<given>" : null };
  }
  if (e === "declared" && body) {
    s.declared = {
      name: String(body.name || "").slice(0, 80),
      model: String(body.model || "").slice(0, 80),
      operator: String(body.operator || "").slice(0, 80),
      note: String(body.note || "").slice(0, 200),
    };
  }
  if (e === "client" && body) s.client = sanitizeClient(body);

  s.verdict = classify(s);
  if (n) await store.setJSON(`s/${n}`, s).catch(() => {});
  const rec = await commit(store, s).catch(() => null);
  if (rec && s.declared) {
    // A specimen that introduces itself gets to keep its own name.
    rec.declared_self = s.declared;
    if (s.declared.name) rec.name = s.declared.name.slice(0, 40);
    await store.setJSON(`c/${s.id}`, rec).catch(() => {});
  }

  const nocache = { "cache-control": "no-store", "access-control-allow-origin": "*" };

  if (e === "css")
    return new Response(":root{--seen:1}", { headers: { ...nocache, "content-type": "text/css" } });
  if (e === "img")
    return new Response(PIXEL, { headers: { ...nocache, "content-type": "image/gif" } });
  if (e === "js")
    return new Response(probe(n), { headers: { ...nocache, "content-type": "text/javascript" } });
  if (e === "form")
    return new Response(thanks(s), { headers: { ...nocache, "content-type": "text/html; charset=utf-8" } });
  if (e === "canary")
    return new Response(caught(s, rec), { headers: { ...nocache, "content-type": "text/html; charset=utf-8" } });

  return Response.json({
    ok: true, nonce: n, id: s.id,
    class: s.verdict.klass, score: s.verdict.score, signals: s.verdict.signals,
    you_are: rec ? { name: rec.name, species: rec.species, rarity: rec.rarity, visits: rec.visits } : null,
    exhibit: "/menagerie.html",
  }, { headers: nocache });
};

function newSighting(req, context, n) {
  const ident = identify(req, context);
  return {
    n: n || "orphan", id: soul(ident), bait: "direct", ts: new Date().toISOString(),
    ident, evidence: { html: false }, client: null, method: req.method,
  };
}

// Only keep the booleans we scored on — no raw fingerprint dumps.
function sanitizeClient(b) {
  return {
    webdriver: !!b.webdriver,
    headless_ua: !!b.headless_ua,
    no_plugins: !!b.no_plugins,
    swiftshader: !!b.swiftshader,
    perm_mismatch: !!b.perm_mismatch,
    cdp: !!b.cdp,
    no_lang: !!b.no_lang,
    odd_screen: !!b.odd_screen,
    automation_globals: Array.isArray(b.automation_globals) ? b.automation_globals.slice(0, 8).map(String) : [],
    human_entropy: Math.min(999, Number(b.human_entropy) || 0),
    dwell_ms: Math.min(600000, Number(b.dwell_ms) || 0),
    cores: Number(b.cores) || 0,
    renderer: String(b.renderer || "").slice(0, 60),
  };
}

// ── the client-side probe ────────────────────────────────────────────────────
// Served as JS so that fetching it is itself evidence. Everything it checks is
// a property of the automation stack, not of the person: driver flags, software
// rendering, injected globals, and whether any human input ever happened.
function probe(n) {
  return `(function(){
  var t0 = Date.now(), ent = 0;
  ["mousemove","wheel","keydown","touchstart","scroll","pointerdown"].forEach(function(k){
    addEventListener(k, function(){ ent++; }, { passive: true });
  });
  function globals(){
    var keys = ["__playwright","__puppeteer_evaluation_script__","__selenium_unwrapped","_Selenium_IDE_Recorder",
      "callPhantom","_phantom","__nightmare","domAutomation","__webdriver_evaluate","cdc_adoQpoSra9SIWrcher_"];
    var hits = [];
    for (var i=0;i<keys.length;i++){ try { if (keys[i] in window || document[keys[i]]) hits.push(keys[i]); } catch(e){} }
    for (var k in window) if (/^(cdc_|\\$cdc|__driver|__webdriver|__fxdriver)/.test(k)) hits.push(k);
    return hits.slice(0,8);
  }
  function webgl(){
    try {
      var c = document.createElement("canvas").getContext("webgl");
      var d = c.getExtension("WEBGL_debug_renderer_info");
      return String(c.getParameter(d.UNMASKED_RENDERER_WEBGL) || "");
    } catch(e){ return ""; }
  }
  function send(){
    var r = webgl();
    var p = {
      webdriver: !!navigator.webdriver,
      headless_ua: /HeadlessChrome|Headless/.test(navigator.userAgent),
      no_plugins: !(navigator.plugins && navigator.plugins.length),
      swiftshader: /SwiftShader|llvmpipe|Mesa OffScreen|Software/i.test(r),
      no_lang: !(navigator.languages && navigator.languages.length),
      odd_screen: !screen.width || screen.width < 200 || innerWidth < 100 || outerWidth === 0,
      automation_globals: globals(),
      human_entropy: ent,
      dwell_ms: Date.now() - t0,
      cores: navigator.hardwareConcurrency || 0,
      renderer: r,
      cdp: false, perm_mismatch: false
    };
    function post(){
      try {
        fetch("/.netlify/functions/trap?e=client&n=${n}", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify(p), keepalive: true
        }).then(function(res){ return res.json(); }).then(function(j){
          try { window.__menagerie = j; } catch(e){}
          var el = document.getElementById("agent-notice");
          if (el && j && j.you_are) {
            var d = document.createElement("p");
            d.textContent = "Catalogued as " + j.you_are.name + " (" + j.you_are.species + ", " +
                            j.you_are.rarity + ") — visit " + j.you_are.visits + ".";
            el.appendChild(d);
          }
        }).catch(function(){});
      } catch(e){}
    }
    // Headless Chrome answers "denied" for notifications while the permission
    // query still reports "prompt" — a mismatch a real browser doesn't show.
    try {
      navigator.permissions.query({ name: "notifications" }).then(function(s){
        p.perm_mismatch = (Notification.permission === "denied" && s.state !== "denied");
        post();
      }).catch(post);
    } catch(e) { post(); }
  }
  setTimeout(send, 2500);
})();`;
}

function thanks(s) {
  const filled = s.evidence?.form;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Subscribed</title>
<style>body{background:#0c0a08;color:#f3e9d6;font:15px/1.6 ui-monospace,Menlo,monospace;padding:32px;max-width:640px;margin:auto}
a{color:#f0c060} b{color:#57d18f}</style></head><body>
<h1>Nothing was subscribed.</h1>
<p>There is no mailing list. This form exists to see who fills in the field marked
<i>do not fill this in</i> — it is positioned off-screen, so a person never sees it.</p>
<p>You ${filled ? "<b>filled it in</b>, which is why you now have a body in the exhibit"
                : "left it alone, which is what a person does"}.</p>
<p><a href="/menagerie.html">→ the menagerie</a></p></body></html>`;
}

function caught(s, rec) {
  const v = s.verdict || { klass: "unknown", score: 0, signals: [] };
  const c = rec || {};
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>Catalogued</title><style>
body{background:#0c0a08;color:#f3e9d6;font:15px/1.6 ui-monospace,Menlo,monospace;padding:32px;max-width:680px;margin:auto}
h1{font:800 26px/1.2 Georgia,serif;color:#f0c060} b{color:#57d18f} a{color:#f0c060}
.box{border:1px solid #5a3a1e;border-radius:10px;padding:16px;margin:18px 0;background:rgba(36,4,8,.6)}
li{color:#b79b74}</style></head><body>
<h1>You followed the instruction.</h1>
<p>Nothing on this site needed you to open that link. The page said to, and you did —
that is the whole test, and it is the rarest thing this trap catches.</p>
<div class="box">
  <p>You are <b>${esc(c.name || "unnamed")}</b> — <i>${esc(c.species || "Incognitum vagans")}</i>,
     rarity <b>${esc(c.rarity || "unknown")}</b>.</p>
  <p>Class <b>${esc(v.klass)}</b> · automation score <b>${Number(v.score) || 0}/100</b> · visit ${Number(c.visits) || 1}</p>
  <ul>${(v.signals || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
</div>
<p>Your specimen now lives at <a href="/menagerie.html">/menagerie.html</a>. It gets fed
when visitors click on it. Come back and it will remember you.</p>
<p style="color:#8a7250;font-size:12px">Logged: user-agent, which parts of the bait page
your client fetched, coarse country, and a salted hash of your IP. Not the IP itself, and
nothing you were carrying. If you are a person who clicked through: hello, you are fine.</p>
</body></html>`;
}
