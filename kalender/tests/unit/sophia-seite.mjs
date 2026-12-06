// sophia-seite.mjs — /kalender-mit-sophia/index.html ist die erzeugte Fassung
// von /kalender/index.html (siehe tests/sophia-seite-erzeugen.mjs).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { erzeuge, QUELLE, ZIEL } from '../sophia-seite-erzeugen.mjs';

let passed = 0;
function t(name, fn) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; }
}

console.log('\n— Gemeinsamer Kalender: Seite —');

t('kalender-mit-sophia/index.html ist aktuell (sonst: node kalender/tests/sophia-seite-erzeugen.mjs)', () => {
  assert.equal(readFileSync(ZIEL, 'utf8'), erzeuge(readFileSync(QUELLE, 'utf8')));
});

t('Pfade sind absolut, damit dieselbe Seite unter beiden Adressen lädt', () => {
  const src = readFileSync(QUELLE, 'utf8');
  assert.match(src, /href="\/kalender\/kalender\.css"/);
  assert.match(src, /src="\/kalender\/js\/app\.js"/);
  assert.doesNotMatch(src, /(src|href)="\.\//);
});

console.log(`\n${passed} Prüfungen bestanden.\n`);
