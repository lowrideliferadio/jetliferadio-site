import * as esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'esm',
  outfile: 'js/game.js',
  target: 'es2020',
  legalComments: 'none',
  loader: { '.wasm': 'dataurl' },
});
