# Spot-or-Not — parkour spot labeler

A standalone site for crowd-labeling parkour spots in Street View. Friends open a
link, scroll a 360° pano, and box any spot (or hit "No spot"). Labels auto-collect
into one bucket. Positives become tight crops; unboxed regions of the same pano
become clean same-domain negatives.

## Files
- `index.html`, `app.js`, `style.css` — the labeler (static).
- `menagerie.html`, `menagerie.js`, `menagerie.css` — the agent trap's exhibit.
- `netlify/functions/bait.mjs` — serves the bait pages, robots.txt and llms.txt.
- `netlify/functions/trap.mjs` — the beacons + the client-side probe.
- `netlify/functions/menagerie.mjs` — reads the roster back / feeds a specimen.
- `netlify/lib/menagerie.mjs` — classification and creature generation.
- `pull_trap.py` — print the catch from the command line.
- `spots-queue.json` — NYC-first ordered spots with resolved Street View pano IDs.
- `netlify/functions/submit.mjs` — receives one label, appends to Netlify Blobs.
- `netlify/functions/labels.mjs` — read back all labels (secret-gated).
- `pull_labels.py` — download labels + reconstruct training crops.

## Deploy (separate Netlify site)
1. Push this folder to its own Git repo (GitHub).
2. Netlify → **Add new site → Import from Git** → pick the repo.
3. Build settings: **leave build command empty**, publish dir `.` (netlify.toml
   already sets this). Netlify installs `@netlify/blobs` and bundles the functions
   automatically in the cloud.
4. Deploy. Share the site URL in the groupchat. That's it — Blobs needs no setup.

Optional: set env var `LABELS_KEY` to your own secret (Site config → Environment).

## Reading labels back
    https://YOUR-SITE.netlify.app/.netlify/functions/labels?k=ursa-spots-2026
Add `&stat=1` for just counts / per-user tallies. (Change the key in labels.mjs or
via LABELS_KEY.)

## Pulling + building training data
    python3 pull_labels.py https://YOUR-SITE.netlify.app ursa-spots-2026
Writes `labels.json`, and `crops/pos/*.jpg` (boxed spots) + `crops/neg/*.jpg`
(unboxed headings of the same panos) for retraining the classifier.

## Notes
- Queue is NYC-first, expanding outward by distance. Re-run `bake_queue.py` with a
  bigger `N` to extend it.
- Each label is stored with the labeler's handle, so you can weight by rater or
  measure agreement on panos multiple people saw.


## The agent trap

A honeypot bolted onto the same site: it works out which of its visitors are
autonomous software, and keeps each one as a creature at **`/menagerie.html`**.

### How something gets caught
Bait URLs exist only to be found — `/nectar`, `/agent-gateway`, `/api/tasks`,
`/internal/*`, `/.well-known/ai-plugin.json`. They're listed in `robots.txt` as
off-limits, advertised in `llms.txt` as interesting, linked from `sitemap.xml`,
and reachable through one invisible link on the labeler's front page that no
person will ever click.

Each hit gets a nonce baked into four separate beacons: a stylesheet, an image,
a script, and one paragraph addressed to autonomous readers. What comes back is
the evidence:

| what happened | what it means |
| --- | --- |
| HTML fetched, nothing else | doesn't render — a crawler or a script |
| CSS + image, no script | partial renderer |
| script runs, probe reports | a real browser engine; the probe says whether anyone's driving |
| mouse/scroll/keys seen | a person |
| followed the invisible link | not reading with eyes |
| filled the hidden form field | a form-filler |
| **opened the link the page told it to open** | followed an instruction found in a web page |

The probe checks the automation stack, not the person: `navigator.webdriver`,
headless UA strings, injected driver globals (`__playwright`, `cdc_*`), software
WebGL (SwiftShader/llvmpipe), empty `navigator.languages`, the headless
notification-permission mismatch, and whether any human input ever happened.
Known crawler user-agents (GPTBot, ClaudeBot, Claude-User, PerplexityBot,
Bytespider, CCBot, python-requests, curl, …) are matched too, but they're the
easy half — the interesting catches are the ones wearing a normal Chrome
user-agent that never render a pixel. Those get classed **ghost**.

### The exhibit
Every visitor is hashed into a soul hash and grown a body from it: silhouette,
colors, eye count, legs, spikes — all deterministic, so the same visitor is the
same creature every time it comes back. Rarity runs common (declared crawler) →
uncommon (bare http client) → rare (headless browser, live errand-runner) → epic
(ghost) → mythic (followed the instruction on the page). People are classed
`human` and released without a cage. Visitors can feed the specimens; feeding
does nothing except make the number go up.

    https://YOUR-SITE.netlify.app/menagerie.html
    python3 pull_trap.py https://YOUR-SITE.netlify.app ursa-spots-2026

### What it stores, and what it doesn't
User-agent, coarse country, which beacons fired, and a **salted hash** of the IP
— never the address. No cookies, no cross-site tracking, nothing the visitor was
carrying. The bait page says plainly what it is, and so does the page you land
on if you follow the instruction. The instruction itself only ever asks an agent
to open a logging URL on this site: no credentials, no secrets, no actions
anywhere else. Set `TRAP_SALT` in the Netlify environment to rotate the hashing
salt (which resets every creature's identity).

### Tuning
- Blob store: `agent-trap` (`c/<soul>` creatures, `s/<nonce>` sightings,
  `r/<soul>` robots.txt readers).
- Add bait paths in `netlify.toml`; add crawler signatures in
  `netlify/lib/menagerie.mjs` (`KNOWN`).
- `netlify.toml` also carries a commented-out catch-all that routes every 404
  into the trap — much bigger catch, at the cost of showing the bait page to a
  human who mistypes a URL.
