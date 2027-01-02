// seite.mjs — /trainingspläne/index.html ist aktuell und vollständig; dazu die
// Eingaben, die der Trainer von Hand macht.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { erzeuge, module, ZIEL } from '../../seite-erzeugen.mjs';
import { leseDauer, leseKm, dauer, kmText } from '../../js/teile.js';
import { kalenderwoche } from '../../js/kalender.js';
import { t, fertig } from '../_pruefung.mjs';

console.log('\n— Seite —');

await t('trainingspläne/index.html ist aktuell (sonst: node trainingsplaene/seite-erzeugen.mjs)', () => {
  assert.equal(readFileSync(ZIEL, 'utf8'), erzeuge());
});

await t('Der Ordner heißt mit einem einzelnen Zeichen „ä“ (NFC), wie Browser es anfragen', () => {
  const wurzel = new URL('../../../', import.meta.url);
  const da = readdirSync(wurzel).filter((n) => n.normalize('NFC') === 'trainingspläne'.normalize('NFC'));
  assert.deepEqual(da, ['trainingspläne'.normalize('NFC')]);
});

await t('Alle Module werden mit Fingerabdruck geladen', () => {
  const html = readFileSync(ZIEL, 'utf8');
  const karte = JSON.parse(/<script type="importmap">\s*([\s\S]*?)<\/script>/.exec(html)[1]).imports;
  const alle = module();
  assert.ok(alle.length > 25);
  for (const url of readdirSync(new URL('../../js/', import.meta.url)).map((f) => `/trainingsplaene/js/${f}`)) {
    assert.ok(alle.includes(url), `${url} wird nirgends benutzt`);
  }
  for (const url of alle) if (!url.endsWith('/app.js')) assert.match(karte[url], /\?v=[0-9a-f]{10}$/, url);
  assert.match(html, /src="\/trainingsplaene\/js\/app\.js\?v=[0-9a-f]{10}"/);
});

console.log('\n— Eingaben —');

await t('Dauer: Minuten, Stunden, gemischt', () => {
  const f = { 60: 60, '1:15': 75, '0:45': 45, '1h15': 75, '1 h 15 min': 75, '1,5 h': 90, '2h': 120, '90 min': 90, "45'": 45, '': null, 0: null };
  for (const [ein, aus] of Object.entries(f)) assert.equal(leseDauer(ein), aus, ein);
  for (const ein of ['abc', '1:75', '1:2:3', '-5', '12 km']) assert.equal(leseDauer(ein), undefined, ein);
});

await t('Distanz: Komma, Punkt, Meter', () => {
  const f = { '12,5': 12.5, '12.5 km': 12.5, 10: 10, '400 m': 0.4, '1,8': 1.8, '': null };
  for (const [ein, aus] of Object.entries(f)) assert.equal(leseKm(ein), aus, ein);
  for (const ein of ['zehn', '5:00', '-3']) assert.equal(leseKm(ein), undefined, ein);
});

await t('Anzeige bricht nicht zwischen Zahl und Einheit um', () => {
  assert.equal(dauer(45), '45\u00a0min');
  assert.equal(dauer(59.7), '1:00\u00a0h');
  assert.equal(dauer(125), '2:05\u00a0h');
  assert.equal(kmText(12.5), '12,5\u00a0km');
  assert.equal(leseDauer(dauer(125)), 125);
});

await t('Kalenderwochen nach ISO', () => {
  const kw = (j, m, d) => kalenderwoche(new Date(j, m - 1, d));
  assert.equal(kw(2026, 12, 28), 53);
  assert.equal(kw(2027, 1, 4), 1);
  assert.equal(kw(2027, 12, 27), 52);
  assert.equal(kw(2029, 1, 1), 1);
  assert.equal(kw(2027, 7, 5), 27);
});

fertig();
