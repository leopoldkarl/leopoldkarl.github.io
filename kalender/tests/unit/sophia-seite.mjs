// sophia-seite.mjs — /kalender-mit-sophia/index.html ist die erzeugte Fassung
// von /kalender/index.html (siehe tests/sophia-seite-erzeugen.mjs).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { erzeuge, versionen, QUELLE, ZIEL } from '../sophia-seite-erzeugen.mjs';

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

t('Keine Reiterleiste im gemeinsamen Kalender, eigener Name und Titel', () => {
  const html = readFileSync(ZIEL, 'utf8');
  assert.doesNotMatch(html, /<nav class="segmented pages"/);
  assert.doesNotMatch(html, /data-page="/);
  assert.match(html, /<title>Kalender Sophia &amp; Leo<\/title>/);
  assert.match(html, /<html lang="de" data-modus="sophia">/);
});

t('Alle Module und das Stylesheet tragen ihren aktuellen Fingerabdruck', () => {
  const html = readFileSync(ZIEL, 'utf8');
  const v = versionen();
  const map = JSON.parse(/<script type="importmap">\s*([\s\S]*?)<\/script>/.exec(html)[1]);
  for (const [f, h] of Object.entries(v.js)) {
    assert.equal(map.imports[`/kalender/js/${f}`], `/kalender/js/${f}?v=${h}`, f);
  }
  assert.match(html, new RegExp(`src="/kalender/js/app\\.js\\?v=${v.js['app.js']}"`));
  assert.match(html, new RegExp(`href="/kalender/kalender\\.css\\?v=${v.css}"`));
});

console.log(`\n${passed} Prüfungen bestanden.\n`);
