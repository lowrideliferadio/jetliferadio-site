// Title-screen map picker registry. To add a map (London next): write src/<name>.js exporting an async
// build(ctx) that returns the same object as buildLA/buildDallas (root, spawn, places, free, collide,
// checkBounds, off, ...), then add one line below. The picker buttons, the title eyebrow and the loader
// all come from this list.
import { buildLA } from './la.js';
import { buildDallas } from './dallas.js';

export const MAPS = [
  { id: 'la', name: 'Los Angeles', button: 'LA \u00b7 The Hood', eyebrow: 'LOS ANGELES', hud: 'LA', build: buildLA },
  { id: 'dallas', name: 'Downtown Dallas', button: 'Dallas \u00b7 Downtown', eyebrow: 'DOWNTOWN DALLAS', hud: 'DALLAS', build: buildDallas },
];
export const DEFAULT_MAP = 'la';
