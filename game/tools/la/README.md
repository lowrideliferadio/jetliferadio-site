# Los Angeles map pipeline

Source: "Map - LA GANGWAR SIMULATOR 3D" by Villanueva-Jonatan-32621 on Sketchfab (CC BY 4.0). The raw glTF and
textures are **not** committed. Unzip the Sketchfab glTF into <work>/../src (scene.gltf, scene.bin, textures/), set
`SRC` in load.py if you use another path, then from a work dir containing these scripts:

1. `python3 dump.py` - flatten the node tree to world-space triangles (tris.npz).
2. `python3 rast.py` - asphalt raster (asph.npy), used to put the GO spots on real streets.
3. `python3 prep.py` - flatten curbs (y' = max(0, y - 0.2)), scale x1.15, recentre on (160, 64), build the
   1 m drivable grid (ground minus house roofs / walls / props, connected to the spawn street) and dump the
   per-material buffers m0..m4 (.pos/.uv).
4. `python3 places.py` - trim the far-west exit tunnel, write drive.bin / drive.json and the GO spots
   (places.json: nearest wide street cell to each landmark, facing the longest straight run).
5. `node tools/prepare-la.mjs <work> <src>` - weld, position+UV simplify (ERR=0.004), JPG atlases, unlit +
   quantized + meshopt GLB -> assets/la/la.glb.

Copy drive.bin next to la.glb. The elevated freeway stays in the model but is not drivable. Game axes are the
scan's own (x, z), with the root offset at x = 8000 in the world so it never overlaps Dallas (x = 4000).
