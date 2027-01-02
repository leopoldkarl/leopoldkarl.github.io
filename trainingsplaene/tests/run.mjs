// run.mjs — alle Prüfungen von /trainingspläne.
//
//   node trainingsplaene/tests/run.mjs          alles
//   node trainingsplaene/tests/run.mjs unit     nur ohne Browser
//
// Braucht Node ab 22.13 (node:sqlite); die Browserprüfungen zusätzlich
// Playwright mit Chromium (npm i -g playwright && npx playwright install chromium).

import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const ergebnisse = [];
for (const art of process.argv[2] === 'unit' ? ['unit'] : ['unit', 'browser']) {
  for (const f of (await readdir(path.join(HIER, art))).filter((n) => n.endsWith('.mjs')).sort()) {
    const ok = await new Promise((fertig) => {
      spawn(process.execPath, ['--no-warnings', path.join(HIER, art, f)], { stdio: 'inherit' }).on('exit', (code) => fertig(code === 0));
    });
    ergebnisse.push([`${art}/${f}`, ok]);
  }
}
console.log('Zusammenfassung:');
for (const [n, ok] of ergebnisse) console.log(`  ${ok ? 'ok ' : '‼  '} ${n}`);
process.exitCode = ergebnisse.every(([, ok]) => ok) ? 0 : 1;
