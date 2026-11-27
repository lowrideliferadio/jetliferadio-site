# Jet Life Radio

Public GitHub Pages site for [Jet Life Radio](https://lowrideliferadio.github.io/jetliferadio-site/) — 24/7 internet radio for Curren$y and the Jet Life Recordings catalog.

This repo is an independent copy of the Lowride Life Radio site, rebranded for Jet Life. It holds the live static build at the repository root (`.nojekyll`). Pages is served from the `main` branch, folder `/`. There are no server secrets in this tree.

Until `jetliferadio.com` is bought and pointed here, the preview URL is:

https://lowrideliferadio.github.io/jetliferadio-site/

The player is configured for `https://stream.jetliferadio.com` (HTTPS on port 443) but ships in **prelaunch** mode so it does not touch the live Lowride stream. Flip `prelaunch` to `false` in `js/config.js` once that stream is on the air.

The car-deck player (Night Rider, Multi-CD, Stack, Touch) is the same style of deck as Lowride Life Radio, restyled in a black, white and gold Jet Life palette.

The site links out to the official shop at [jetlifeapparel.com](https://jetlifeapparel.com) (clean URL, no ad tracking) and shows the latest clothing in a carousel at the bottom of the page.

See `docs/SETUP.md` for domain DNS, the stream subdomain plan, and the music-loading checklist.

Do not add a `CNAME` file until `jetliferadio.com` DNS is live — a CNAME would redirect this github.io preview to a domain that does not exist yet. A ready-to-use example is in `CNAME.example`.
