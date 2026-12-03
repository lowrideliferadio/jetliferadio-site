# Parity: Lowride control room → Jet Life Radio station control

`stream/` (the control room) and `stream/studio/` (the phone studio remote) are the same pages as the Drum Work Radio ports of the Lowride Life Radio control room, as of the Drum Work commits through `b866f29` (Dec 2, 2026: studio remote, search across all media, queue lag fix, Group Chat removed, upload 502 retry). Same markup, ids, CSS, controls and behavior.

**What differs from the Drum Work copy (identity only):**
1. Name, logo (`assets/jlr-mark.png`, the Jet Life mark from the main site), subline, host names, public-site link and colors come from `stream/config.js` → `IDENTITY` and `../theme.json` (Jet Life black, white and gold).
2. Browser storage keys use a `jlr` prefix so nothing mixes with Drum Work (both live on the same github.io address).
3. Favicon, apple-touch-icon and the default track art are the Jet Life ones.
4. Not copied: Drum Work's pixel-dungeon public-site CSS and tiles (unused by these pages), and Drum Work's server/domain notes.

**DEMO.** `API_BASE` is empty, so every `/api/*` call is answered in the browser by `lr/demo-core.js` and `lr/mock.js` (sample data, labeled SIM / DEMO). Nothing broadcasts and nothing is saved on a server. Women-only produced voices stay enforced in the demo.

**Not connected to anything.** A real station needs its own server that answers the routes in `API-CONTRACT.md`. Nothing in this folder touches the Lowride or Drum Work servers.
