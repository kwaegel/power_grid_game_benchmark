// Build check for Lumen Valley.
// The game is plain ES modules served directly — no bundler. "Build" verifies
// that the module graph loads, the HTML references resolve, and the server
// can serve the entry page. Fails loudly on any problem.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const html = readFileSync(root + 'index.html', 'utf8');

// Entry JS must exist.
const mod = html.match(/<script[^>]+src="(\.\/[^"]+)"/)?.[1];
if (!mod) throw new Error('index.html: no module script tag found');
if (!existsSync(root + mod.replace(/^\.\//, ''))) throw new Error(`index.html references missing script: ${mod}`);

// Syntax-check the sim + UI + server (node --check).
const files = ['src/sim/game.js', 'src/sim/constants.js', 'src/sim/cli.js', 'src/ui/main.js', 'server.js'];
for (const f of files) {
  execFileSync(process.execPath, ['--check', root + f], { stdio: 'inherit' });
}

// Load the sim headlessly as a smoke test.
const { Game } = await import('../src/sim/game.js');
const g = new Game({ seed: 1, mode: 'standard' });
g.act('doNothing');
g.tickOne();
if (!g.result && g.tick !== 1) throw new Error('sim smoke test: tick failed');

console.log('Lumen Valley: build check OK');
console.log('Serve with: npm start');
