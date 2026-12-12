# Downtown Dallas map pipeline

Source: "Dallas-City Skyline" by SamiArt3D on CGTrader (free, Royalty Free License). The raw OBJ/FBX and
8K textures are **not** committed. Unzip Dallas_City.obj.zip and Textures.zip into <work>/src, then:

1. Shrink textures to 2048 JPG into <work>/tex2k/dallas_N.jpg (PIL, Lanczos, q82).
2. `python3 raster.py` - top-down height + colour raster of the scan (2 m cells).
3. `python3 ground.py` - smooth street-level ground estimate.
4. `python3 flatten.py` - subtract the ground so every street sits on y = 0, squash street bumps,
   scale x1.15 to metres, recentre on downtown, dump per-part buffers + a wall raster.
5. `python3 drive.py` - 2 m drivable grid -> assets/dallas/drive.bin (bits, little-endian, row = z).
6. `node tools/prepare-dallas.mjs <work>` -> assets/dallas/dallas.glb (unlit, quantized, meshopt).

Game axes: north = -x, east = -z. Main St runs from Dealey Plaza (139.5, 504) toward (-35.8, -173.7).
