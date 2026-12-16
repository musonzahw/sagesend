import { build } from 'esbuild';
import path from 'node:path';

const outputFile = process.argv[2];
if (!outputFile) {
  throw new Error('Provide the output path for the bundled Electron backend.');
}

await build({
  entryPoints: [path.resolve('backend/node/server.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: outputFile,
  external: ['vite', 'swagger-ui-dist'],
});
