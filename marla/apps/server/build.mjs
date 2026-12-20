// Bundles the API and the worker into dist/ with esbuild. Node packages stay external.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts', 'src/worker.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  packages: 'external',
  // @marla/shared is TypeScript source inside the monorepo: bundle it.
  alias: { '@marla/shared': '../../packages/shared/src/index.ts' },
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: 'info',
});
