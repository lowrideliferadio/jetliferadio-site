# Lowride Life — credits

Stage 1 of the South Side lowrider, served at `/game/`. Every asset below is free to use. Nothing here was purchased.

## Car

**1962 Chevrolet Impala SS** — Ernie's own model file (a Cinema 4D glTF export he supplied for the game). Kept as he sent it: its own candy-red body, gold wire wheels with knock-offs, whitewalls, chrome, glass, white interior, engine bay and frame.

What changed for the game (`tools/prepare-impala62.mjs`): the posed three-wheel scene was baked flat into the car's own frame, loose rear-axle helper shapes (spheres, tubes, cylinders and boxes posed with the tilt) and empty C4D null boxes were dropped, the materials were grouped into a small palette, the mesh was welded and simplified from about 1.06 million to about 198 thousand triangles, the doors, hood and trunk were kept as their own pivoted nodes, one of its four wheels became a shared spinning wheel, and the file was meshopt-compressed to about 1 MB. Candy clearcoat and flake are applied in the engine. The same body is reused, in solid candy colors, for the parked cars.

The source file is not committed.

## Second car

**1980s Cadillac** — Ernie's own model file (an FBX he supplied for the game; `tools/cadillac-fbx-to-glb.py` converts it with Blender, `tools/prepare-cadillac.mjs` bakes it). Kept as modelled: body, glass, lamps, chrome trim, grille, plate, dark-red interior. What changed for the game: its four stock wheels and tires were dropped (it has no separate frame; its flat floor pan is body and stays), the lowrider gold wire wheel and whitewall from the Impala file go on instead, the paint is swapped for the engine's candy clearcoat in light blue, the body is lowered so the stock axle height sits on the new wheel radius, and the mesh was welded and simplified from about 1.4 million to about 100 thousand triangles and meshopt-compressed to under 1 MB (assets/cadillac.glb). The source FBX and the converted file are not committed. The same hydraulic chassis and hydraulics sit under it (stretched to its wheelbase). Pick it on the title screen; the Impala stays the default.

## Chassis

**Lowrider Hydraulic Chassis (incomplete)** by Unforgettable Name ([sketchfab.com/austinchasejez23](https://sketchfab.com/austinchasejez23)), [Sketchfab model page](https://sketchfab.com/3d-models/lowrider-hydraulic-chassis-incomplete-510846784d2544a69eda2426daeaf900), licensed [CC BY-NC 4.0](http://creativecommons.org/licenses/by-nc/4.0/) (credit required, no commercial use). This work is based on that model.

What changed for the game (tools/prepare-chassis.mjs): the three-wheel pose was straightened, the posed wheels and front suspension were dropped (the Impala has its own; the Cadillac gets the same frame stretched to its wheelbase), the frame was squashed to fit under the floor pan, the mesh was welded and simplified from about 89 thousand to about 40 thousand triangles and meshopt-compressed to about 0.6 MB (assets/chassis.glb). The frame is painted in the car's candy color in the engine; the rear axle housing follows the rear wheels. The source file is not committed. The game is not published or sold.

## Map: Los Angeles

**Map - LA GANGWAR SIMULATOR 3D** by Villanueva-Jonatan-32621 ([sketchfab.com/vj32621](https://sketchfab.com/vj32621)), [Sketchfab model page](https://sketchfab.com/3d-models/map-la-gangwar-simulator-3d-2141acdad88f4658a9ba8e2a6b0a7d63), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) (credit required). This work is based on that model.

What changed for the game (`tools/prepare-la.mjs`, `tools/la/`): the curbs were flattened so the streets sit on one ground plane, the map was scaled up 15%, the underside faces were dropped, the mesh was welded and simplified from about 830 thousand to about 420 thousand triangles, the 1024 px texture atlases were turned into JPG, and the result was shipped unlit and meshopt-compressed (`assets/la/la.glb`). A 1 m drivable grid (`assets/la/drive.bin`) keeps the car on the streets and out of the houses. The raw source is not committed. The map was pulled from another video game, so it is fine for personal use but not for publishing the game.

## Map: London

**London City** by golukumar ([sketchfab.com/mortalityrexotable](https://sketchfab.com/mortalityrexotable)), [Sketchfab model page](https://sketchfab.com/3d-models/london-city-e57d7a04837d44fdb60f78b3f5a0066d), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) (credit required). This work is based on that model.

What changed for the game (tools/prepare-london.mjs, tools/london/): the invisible lightmap, collision and invisible-wall layers were dropped, both river banks and the bridge deck were flattened so every street sits on one ground plane, the map was scaled to 65% so the streets fit the car, the mesh was welded (about 29 thousand triangles, nothing simplified), the textures were turned into JPG where they had no transparency, and the result was shipped unlit and meshopt-compressed (assets/london/london.glb, about 1.6 MB). A 1 m drivable grid (assets/london/drive.bin) keeps the car on the streets and out of the buildings and the river. The raw source is not committed.

## Hydraulics

Per-corner rams with flow-limited pumps, a sagging battery bank, hop / nose-up hop / stand-on-bumper / dance moves, three-wheel, bumper-scrape sparks and the gold bumpers, tire smoke and skid marks are all code written for this game. The pump whine, solenoid clicks and thumps are synthesized live with Web Audio oscillators; no audio files are used or committed.

## Light

Both are Poly Haven HDRIs, [CC0](https://creativecommons.org/publicdomain/zero/1.0/). They light the scene (reflections on the paint and chrome). The visible sky is a gradient matched to them so the block does not show a photograph of somewhere else.

- [Venice Sunset](https://polyhaven.com/a/venice_sunset) — 1k HDR, daytime / sunset
- [Dikhololo Night](https://polyhaven.com/a/dikhololo_night) — 1k HDR, night

## Surfaces

Poly Haven textures, CC0, resized to WebP:

- [asphalt 02](https://polyhaven.com/a/asphalt_02) — the street
- [concrete floor worn 001](https://polyhaven.com/a/concrete_floor_worn_001) — sidewalks and curbs
- [white plaster 02](https://polyhaven.com/a/white_plaster_02) — stucco walls
- [red brick 03](https://polyhaven.com/a/red_brick_03) — brick houses and the market
- [wood cabinet worn long](https://polyhaven.com/a/wood_cabinet_worn_long) — porches, eaves, wood-sided houses
- [concrete layers 02](https://polyhaven.com/a/concrete_layers_02) — sidewalks
- [roof tiles 14](https://polyhaven.com/a/roof_tiles_14) — roofs
- [corrugated iron 02](https://polyhaven.com/a/corrugated_iron_02) — awnings, lamps, AC units
- [bark willow 02](https://polyhaven.com/a/bark_willow_02) — palm trunks and power poles
- [brown mud dry](https://polyhaven.com/a/brown_mud_dry) — yards and the lot

Houses, the taqueria, the market, palms, curbs, wires, and signs are original geometry textured with those maps. Signs and the wall painting were drawn for this game.

## Type

- [Bebas Neue](https://fonts.google.com/specimen/Bebas+Neue) by Dharma Type, SIL Open Font License
- [Barlow](https://fonts.google.com/specimen/Barlow) by Jeremy Tribby, SIL Open Font License

Shipped as the Fontsource WOFF2 cuts.

## South Austin map

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [ODbL](https://opendatacommons.org/licenses/odbl/). From the Overpass API: the street layout and names of S 1st St, S Congress Ave, Oltorf, Ben White Blvd and William Cannon Dr and the streets around them, building footprints and heights, shop names, and downtown tower heights and positions. `tools/prepare-southaustin.mjs` turns the raw extracts into the tile set under `assets/sa/` (the raw extracts are not committed; the query text is in `tools/osm/*.overpass`). The Texas Capitol dome is added by hand. Murals, shop signs on filler storefronts and the "South Side Rims & Tires" shop are made up for the game. The skyline is compressed to fit the draw distance, with its height exaggerated.

## Hill Country edges

Poly Haven textures, [CC0](https://creativecommons.org/publicdomain/zero/1.0/), resized to WebP:

- [aerial grass rock](https://polyhaven.com/a/aerial_grass_rock) — grass and dirt on the rolling hills
- [rocky terrain 02](https://polyhaven.com/a/rocky_terrain_02) — limestone boulders

## Radio

The car stereo plays the station's public Icecast mount, read from the live site rather than guessed:

- Player config on https://lowrideliferadio.com/js/config.js publishes `https://stream.lowrideliferadio.com/stream` (MP3) and `https://stream.lowrideliferadio.com/stream.aac`.
- Icecast `status-json.xsl` on that same host lists the mount as Lowride Life Radio, `audio/mpeg`, 320 kbps. A direct GET returns `icy-name: Lowride Life Radio`.

Now-playing text is the `title` field from that status JSON.

## Engine

Three.js and cannon-es, both MIT, bundled into `js/game.js`. Meshopt decoder is the three.js build of the meshoptimizer runtime (MIT).

## Downtown Dallas map
"Dallas-City Skyline" by SamiArt3D (CGTrader, free, Royalty Free License). Textures shrunk to 2048 px, ground-flattened, meshopt-compressed: assets/dallas/dallas.glb. Raw scan files are not in git (see tools/prepare-dallas.mjs).

## Street life (traffic, cruise line, people, birds, props)

The NPC traffic, the cruise line and the extra parked cars use `assets/npc/impala_lod.glb` and `assets/npc/cadillac_lod.glb`: heavily simplified copies of Ernie's own Impala and Cadillac files above (`tools/prepare-npc-car.mjs` bakes the body parts together, drops the hidden cabin and engine bay, groups the materials and cuts each car to about 5 thousand triangles, about 70 KB). They are drawn as GPU instances. Their switch moves (front, back, side to side, three wheel, hops, dance, lay) are animation code written for this game.

The people, birds, taco truck, benches, trash cans, hydrants, news boxes, street lamps, stop signs, car show canopy, string lights, inner sidewalk and stars are procedural meshes and canvas-drawn signs written for this game (`src/life.js`). No outside assets were added.
