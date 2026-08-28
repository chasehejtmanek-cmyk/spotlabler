#!/usr/bin/env python3
"""Read the agent trap's catch from the deployed site.

    python3 pull_trap.py https://YOUR-SITE.netlify.app [SECRET]

Without the secret you get the public exhibit (same data as /menagerie.html).
With it you also get the raw sightings, written to trap-sightings.json.
"""
import json
import sys
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "").rstrip("/")
KEY = sys.argv[2] if len(sys.argv) > 2 else ""
if not BASE:
    sys.exit(__doc__)

url = f"{BASE}/.netlify/functions/menagerie" + (f"?k={KEY}" if KEY else "")
data = json.load(urllib.request.urlopen(url, timeout=30))

t = data["tally"]
print(f"{t['total']} specimens · {t['visits']} visits")
print("  by class:  " + ", ".join(f"{k}={v}" for k, v in sorted(t["by_class"].items())))
print("  declared:  " + (", ".join(f"{k}={v}" for k, v in sorted(t["declared"].items())) or "none"))
print()

hdr = f"{'RARITY':9} {'NAME':22} {'CLASS':22} {'SCORE':>5}  {'VIS':>3}  UA"
print(hdr + "\n" + "-" * len(hdr))
for p in data["pets"]:
    print(f"{p['rarity']:9} {p['name'][:22]:22} {p['klass'][:22]:22} {p['score']:>5}  "
          f"{p['visits']:>3}  {(p['ua'] or '(no user-agent)')[:60]}")
    if p.get("declared_self"):
        d = p["declared_self"]
        print(f"{'':9} └ introduced itself: {d.get('name','')} / {d.get('model','')} / {d.get('operator','')}")

json.dump(data["pets"], open("trap-pets.json", "w"), indent=1)
print("\nwrote trap-pets.json")
if "sightings" in data:
    json.dump(data["sightings"], open("trap-sightings.json", "w"), indent=1)
    print(f"wrote trap-sightings.json ({len(data['sightings'])} raw sightings)")
