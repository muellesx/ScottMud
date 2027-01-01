// `npm run preview`: a second ScottMud for looking at the window's layout while the real one is being played.
// It builds into dist-preview, copies the data folder's JSON stores into ~/ScottMud/preview/data (pictures are
// linked, not copied; no credentials, no Gemini key, no logs), and starts Electron with --preview: that copy never
// connects to the game, sends it nothing, paints nothing (--preview-fake-paint: pretends to, with Scar's portrait, saving nothing) and runs no Claude (src/main/main.ts PREVIEW).
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const real = join(homedir(), 'Library', 'Application Support', 'ScottMud');
const out = join(homedir(), 'ScottMud', 'preview', 'data');
mkdirSync(out, { recursive: true });
if (!process.argv.includes('--keep-data')) {
  for (const f of readdirSync(real)) if (f.endsWith('.json')) cpSync(join(real, f), join(out, f));
  if (!existsSync(join(out, 'images')) && existsSync(join(real, 'images'))) symlinkSync(join(real, 'images'), join(out, 'images'));
}
execFileSync('node', ['build.mjs', '--preview'], { stdio: 'inherit' });
const electron = join('node_modules', '.bin', 'electron');
const child = spawn(electron, ['dist-preview/main.js', '--preview', ...process.argv.slice(2).filter(a => a.startsWith('--preview'))], { stdio: 'inherit', detached: true });
child.unref();
console.log(`preview: started (pid ${child.pid}); control socket ${join(out, 'control.sock')}`);
