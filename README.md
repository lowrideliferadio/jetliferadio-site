# Jet Life Radio

Public GitHub Pages site for [Jet Life Radio](https://lowrideliferadio.github.io/jetliferadio-site/) — 24/7 internet radio for Curren$y and the Jet Life Recordings catalog.

This repo is an independent copy of the Lowride Life Radio site, rebranded for Jet Life. It holds the live static build at the repository root (`.nojekyll`). Pages is served from the `main` branch, folder `/`. There are no server secrets in this tree.

Until `jetliferadio.com` is bought and pointed here, the preview URL is:

https://lowrideliferadio.github.io/jetliferadio-site/

The player is configured for `https://stream.jetliferadio.com` (HTTPS on port 443) but ships in **prelaunch** mode so it does not touch the live Lowride stream. The on-page **Schedule** reads `GET /api/schedule` from `stream.jetliferadio.com` once prelaunch is off. Until then (and if that API is down) it uses the committed fallback `assets/schedule/latest.json`. The Jet Life control room’s schedule editor writes to the same API, so the public list updates on its own when the station is live.

While prelaunch is on, the car-deck Play button plays an official Curren$y track from the Jet Life Recordings YouTube channel through the visible in-dash video screen (youtube-nocookie, unmuted, playsinline — no audio files are in this repo) so you can test the deck, including on iPhone. Flip `prelaunch` to `false` in `js/config.js` once the live stream is on the air, and the deck uses `stream.jetliferadio.com` instead.

The car-deck player (Night Rider, Multi-CD, Stack, Touch) is the same style of deck as Lowride Life Radio, restyled in a black, white and gold Jet Life palette.

The now-playing strip and sticky mini-player show **live album art** of the current track, with a short crossfade on change, the same way Lowride Life Radio does. Once the station API is on the air, that art comes from `/api/art/{id}`. If a promo, ID, interview, or other talk item has no cover (or the art URL fails), the official Jet Life Radio logo is used. While prelaunch is on, Play shows the official YouTube thumbnail of the Curren$y test track, and falls back to that same logo. Now-playing and mini-player art use the track title and artist as alt text. A root `favicon.ico` is linked (`sizes="any"`) so browsers don't 404 `/favicon.ico`, alongside the PNG icons and apple-touch-icon. Cache-bust `app.js` and `site.css` to `polish1-jl` after these polish changes.


The site links out to the official shop at [jetlifeapparel.com](https://jetlifeapparel.com) (clean URL, no ad tracking) and shows the latest clothing in a carousel at the bottom of the page.

A matching in-dash video deck sits directly under the car stereo, the same way it does on Lowride Life Radio, and embeds the latest uploads from the official [Jet Life Recordings](https://www.youtube.com/@jetliferecordings) YouTube channel (`UCpwOvOFobbf-qg-gMhrdymQ`). The list is refreshed about every six hours from the channel's public RSS feed into `assets/video/latest.json` (no API key). If that file cannot load, the player falls back to the channel uploads playlist. A thumbnail strip under the unit lets you pick a video. Starting a video pauses the radio, and starting the radio pauses the video.

See `docs/SETUP.md` for domain DNS, the stream subdomain plan, and the music-loading checklist.

Do not add a `CNAME` file until `jetliferadio.com` DNS is live — a CNAME would redirect this github.io preview to a domain that does not exist yet. A ready-to-use example is in `CNAME.example`.

## F5 listener globe (The Jet Life World)
- `js/globe.js`: three.js Earth (NASA Blue Marble day map, Black Marble city lights, clouds, #7EC8E3 atmosphere), lazy-loaded from the vendored
  `js/vendor/three-r171/` (MIT) when #map is near; textures in `assets/earth/` (see CREDITS.txt). No WebGL -> flat atlas fallback
  (`assets/map/world-atlas-*.webp`, Natural Earth public domain, rendered by `tools/render_world_atlas.py`).
- Dots come only from `GET /api/public/map` on `stream.jetliferadio.com`. Prelaunch: no stream server, so no dots. Nothing is invented (also not in `?demo=1`).

## Player audio (dry path, same as Lowride play4)
- `<audio>` -> MediaElementSource -> GainNode -> analysers -> destination on a bare AudioContext. No EQ, compressor, soft-clip, or other DSP in the audible path.
  No `navigator.audioSession`, no `latencyHint`, no forced `sampleRate` (car Bluetooth keeps its route). One MP3 SOURCE tap is held; no 3 s stall reconnect loop.
- Deck volume: linear 0-100% (100% = stream at unity, default), extra makeup gain past 100% up to 5×. Remembered as `etb.vol`. Stack EQ presets light the deck only.
- Spectrum Analyzer (`js/viz.js`): SPACE / TYPE A-D on all four decks, driven by a tap analyser on real stream data only.

## Studio-controlled art (no API field needed)
- Deck Pic: a hidden social with label `_hero` sets the picture above the deck (default `assets/brand/jlr-full.webp`).
- Player Logo: a hidden social with label `_player` sets lock-screen MediaSession art and the sticky mini-player art.
  Labels starting with `_` are never shown in Follow.
