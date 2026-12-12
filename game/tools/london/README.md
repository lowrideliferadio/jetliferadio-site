# London map pipeline

Source: "London City" by golukumar on Sketchfab (CC BY 4.0). The raw glTF and textures are **not** committed.
Unpack the Sketchfab glTF zip into a src folder (scene.gltf, scene.bin, textures/) and point LONDON_SRC at it
(default /workspace/london-map/src/). From a work dir holding these scripts:

1. `python3 dump.py` - flatten the node tree to world-space triangles (tris.npz, names.json).
2. `python3 flat.py` - street-level ground estimate (Gs.npy); prep.py builds the final field G.npy, adding the bridge deck.
3. `python3 prep.py` - drop the invisible lightmap / collision / invisible-wall layers, flatten both river banks and the
   bridge deck so every street sits on y = 0, scale by S (0.65), recentre, build the 1 m drivable grid (free.npy) and dump
   the per-group buffers g_<group>.pos/.uv.
4. `python3 places.py` - keep the connected drivable area that holds the spawn, write drive.bin / drive.json and the six
   GO spots (places.json).
5. `node tools/prepare-london.mjs <work> <src>` - weld, JPG textures, unlit + quantized + meshopt GLB -> assets/london/london.glb.

Copy drive.bin next to london.glb. The map sits at world x = 12000 so it never overlaps LA (8000) or Dallas (4000).
