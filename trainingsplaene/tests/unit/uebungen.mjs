// uebungen.mjs — Kraftübungen als Text. Die Eingabe prüft tests/browser.

import assert from 'node:assert/strict';
import { satzText, uebungsnamen } from '../../js/uebungen.js';
import { sollText } from '../../js/teile.js';
import { t, fertig } from '../_pruefung.mjs';

const text = (saetze, zeit) => satzText({ zeit, saetze: saetze.map(([wdh, kg = null]) => ({ wdh, kg })) }).replaceAll('\u00a0', ' ');

console.log('\n— Kraftübungen —');

await t('Gleiche Sätze werden zusammengefasst, verschiedene aufgezählt', () => {
  assert.equal(text([[10, 60], [10, 60], [10, 60]]), '3 × 10 mit 60 kg');
  assert.equal(text([[10, 60], [8, 65], [8, 65]]), '1 × 10 mit 60 kg, 2 × 8 mit 65 kg');
  assert.equal(text([[12, 22.5]]), '1 × 12 mit 22,5 kg');
  assert.equal(text([[12, 1.25]]), '1 × 12 mit 1,25 kg');
});

await t('Ohne Gewicht, ohne Wiederholungen, auf Zeit, ohne Sätze', () => {
  assert.equal(text([[15], [15]]), '2 × 15');
  assert.equal(text([[null, 80]]), '1 × 80 kg');
  assert.equal(text([[45], [45], [45]], true), '3 × 45 s');
  assert.equal(text([]), '');
});

await t('Vorschläge: eigene und übliche Namen, jeder einmal', () => {
  const n = uebungsnamen([[{ name: 'Kniebeuge' }, { name: 'Zottmancurl' }], null, undefined]);
  assert.ok(n.includes('Zottmancurl') && n.includes('Bankdrücken'));
  assert.equal(n.filter((x) => x === 'Kniebeuge').length, 1);
});

await t('Im Kalender steht die Zahl der Übungen', () => {
  assert.equal(sollText({ min: 40, uebungen: [{}, {}] }).replaceAll('\u00a0', ' '), '40 min · 2 Übungen');
  assert.equal(sollText({ min: 40 }).replaceAll('\u00a0', ' '), '40 min');
});

fertig();
