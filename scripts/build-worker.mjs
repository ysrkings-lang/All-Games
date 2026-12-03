// Bundles src/server/worker.ts into .output/worker.mjs (one file; the "@/" imports are resolved). Run: npm run build:worker
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
await build({
  entryPoints: [resolve(root, 'src/server/worker.ts')],
  outfile: resolve(root, '.output/worker.mjs'),
  bundle: true, platform: 'node', target: 'node20', format: 'esm', sourcemap: false, logLevel: 'info',
  alias: { '@': resolve(root, 'src') },
  define: { 'import.meta.env': '{}' }, // flags such as VITE_* are read by the web app only
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
