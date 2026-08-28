import { getStore } from "@netlify/blobs";
import { RARITY_RANK } from "../lib/menagerie.mjs";

// GET  /.netlify/functions/menagerie          -> the exhibit (public roster + tallies)
// GET  /.netlify/functions/menagerie?k=SECRET -> plus the last 200 raw sightings
// POST {action:"feed", id}                    -> feed one specimen
const SECRET = process.env.LABELS_KEY || "ursa-spots-2026";

export default async (req) => {
  const url = new URL(req.url);
  const store = getStore("agent-trap");
  const cors = { "access-control-allow-origin": "*", "cache-control": "no-store" };

  if (req.method === "OPTIONS")
    return new Response("", { status: 204, headers: { ...cors, "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" } });

  if (req.method === "POST") {
    let b = null;
    try { b = await req.json(); } catch { return new Response("bad json", { status: 400, headers: cors }); }
    if (b?.action !== "feed" || !/^[a-f0-9]{8,32}$/.test(String(b.id || "")))
      return new Response("nope", { status: 400, headers: cors });
    const key = `c/${b.id}`;
    const rec = await store.get(key, { type: "json" }).catch(() => null);
    if (!rec) return new Response("no such specimen", { status: 404, headers: cors });
    rec.fed = Math.min(999999, (rec.fed || 0) + 1);
    rec.last_fed = new Date().toISOString();
    await store.setJSON(key, rec);
    return Response.json({ ok: true, fed: rec.fed }, { headers: cors });
  }

  const { blobs } = await store.list({ prefix: "c/" });
  const pets = [];
  for (const b of blobs) {
    const c = await store.get(b.key, { type: "json" }).catch(() => null);
    if (c) pets.push(publicView(c));
  }
  pets.sort((a, b) =>
    (RARITY_RANK[b.rarity] || 0) - (RARITY_RANK[a.rarity] || 0) ||
    String(b.last_seen).localeCompare(String(a.last_seen)));

  const tally = { total: pets.length, visits: 0, by_class: {}, by_rarity: {}, declared: {} };
  for (const p of pets) {
    tally.visits += p.visits || 0;
    tally.by_class[p.klass] = (tally.by_class[p.klass] || 0) + 1;
    tally.by_rarity[p.rarity] = (tally.by_rarity[p.rarity] || 0) + 1;
    if (p.declared) tally.declared[p.declared] = (tally.declared[p.declared] || 0) + 1;
  }

  const out = { tally, pets };
  if (url.searchParams.get("k") === SECRET) {
    const { blobs: sb } = await store.list({ prefix: "s/" });
    const recent = sb.slice(-200);
    out.sightings = [];
    for (const b of recent) {
      const s = await store.get(b.key, { type: "json" }).catch(() => null);
      if (s) out.sightings.push(s);
    }
    out.sightings.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  }
  return Response.json(out, { headers: cors });
};

// The public exhibit never shows the IP hash — only what the client chose to say
// about itself and what it did here.
function publicView(c) {
  return {
    id: c.id, name: c.name, species: c.species, rarity: c.rarity, blurb: c.blurb,
    klass: c.klass, score: c.score, peak_score: c.peak_score || c.score, visits: c.visits, beacons: c.beacons || 0, fed: c.fed || 0,
    first_seen: c.first_seen, last_seen: c.last_seen, country: c.country,
    declared: c.declared, declared_self: c.declared_self || null,
    ua: (c.uas || [])[c.uas?.length - 1] || "",
    baits: c.baits || [], signals: c.signals || [],
    hue: c.hue, hue2: c.hue2, body: c.body, eyes: c.eyes, legs: c.legs,
    spikes: c.spikes, wiggle: c.wiggle,
  };
}
