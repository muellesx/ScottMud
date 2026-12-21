// Bundles main, preload and renderer with esbuild and copies static assets.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readdirSync } from 'node:fs';

const tests = process.argv.includes('--tests');

if (tests) {
  rmSync('dist-test', { recursive: true, force: true });
  const entries = readdirSync('test').filter(f => f.endsWith('.test.ts')).map(f => `test/${f}`);
  await build({ entryPoints: entries, outdir: 'dist-test', bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'warning' });
} else {
  // (--replay builds into a folder of its own: a ScottMud that's running goes on using dist as it is: REPLAY.md)
  const dist = process.argv.includes('--replay') ? 'dist-replay' : process.argv.includes('--preview') ? 'dist-preview' : 'dist'; // (--preview: a build of its own too, for `npm run preview`)
  mkdirSync(dist, { recursive: true });
  const common = { bundle: true, sourcemap: true, logLevel: 'info' };
  await build({ ...common, entryPoints: ['src/main/main.ts'], outfile: `${dist}/main.js`, platform: 'node', format: 'cjs', external: ['electron'] });
  await build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: `${dist}/preload.js`, platform: 'node', format: 'cjs', external: ['electron'] });
  await build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: `${dist}/renderer.js`, platform: 'browser', format: 'iife' });
  await build({ ...common, entryPoints: ['src/mcp/server.ts'], outfile: `${dist}/mcp.js`, platform: 'node', format: 'cjs', sourcemap: false });
  cpSync('src/renderer/index.html', `${dist}/index.html`);
  cpSync('src/renderer/styles.css', `${dist}/styles.css`);
  cpSync('src/renderer/ui2.css', `${dist}/ui2.css`);
  cpSync('src/main/claude-system.md', `${dist}/claude-system.md`);
}
