// zusammenfuehren.mjs — Drei-Wege-Abgleich im gemeinsamen Kalender.

import assert from 'node:assert/strict';
import { zusammenfuehren } from '../../js/zusammenfuehren.js';

let passed = 0;
function t(name, fn) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; }
}
const ev = (id, title, extra = {}) => ({ id, title, start: '2026-12-07T10:00', ...extra });
const st = (events, extra = {}) => ({ version: 3, events, categories: [{ id: 'k', name: 'K' }], ...extra });
const titel = (s) => s.events.map((e) => `${e.id}:${e.title}`).sort();

console.log('\n— Gemeinsamer Kalender: Zusammenführen —');

t('Beide tragen gleichzeitig etwas ein: beides bleibt', () => {
  const B = st([ev('a', 'A')]);
  const r = zusammenfuehren(B, st([ev('a', 'A'), ev('l', 'Leo neu')]), st([ev('a', 'A'), ev('s', 'Sophia neu')]));
  assert.deepEqual(titel(r.state), ['a:A', 'l:Leo neu', 's:Sophia neu']);
  assert.equal(r.konflikte, 0);
});

t('Verschiedene Termine geändert: beide Änderungen bleiben', () => {
  const B = st([ev('a', 'A'), ev('b', 'B')]);
  const r = zusammenfuehren(B, st([ev('a', 'A lokal'), ev('b', 'B')]), st([ev('a', 'A'), ev('b', 'B fern')]));
  assert.deepEqual(titel(r.state), ['a:A lokal', 'b:B fern']);
});

t('Derselbe Termin auf beiden Seiten geändert: Server gewinnt, als Konflikt gezählt', () => {
  const B = st([ev('a', 'A')]);
  const r = zusammenfuehren(B, st([ev('a', 'lokal')]), st([ev('a', 'fern')]));
  assert.deepEqual(titel(r.state), ['a:fern']);
  assert.equal(r.konflikte, 1);
});

t('Gelöscht auf einer Seite, unberührt auf der anderen: weg', () => {
  const B = st([ev('a', 'A'), ev('b', 'B')]);
  assert.deepEqual(titel(zusammenfuehren(B, st([ev('b', 'B')]), B).state), ['b:B']);
  assert.deepEqual(titel(zusammenfuehren(B, B, st([ev('a', 'A')])).state), ['a:A']);
});

t('Gelöscht auf einer Seite, geändert auf der anderen: die Änderung bleibt', () => {
  const B = st([ev('a', 'A')]);
  assert.deepEqual(titel(zusammenfuehren(B, st([]), st([ev('a', 'A geändert')])).state), ['a:A geändert']);
  assert.deepEqual(titel(zusammenfuehren(B, st([ev('a', 'A geändert')]), st([])).state), ['a:A geändert']);
});

t('Kategorien werden ebenso je ID vereint', () => {
  const B = st([], { categories: [{ id: 'k', name: 'K' }] });
  const r = zusammenfuehren(B,
    st([], { categories: [{ id: 'k', name: 'K' }, { id: 'neu', name: 'Leo' }] }),
    st([], { categories: [{ id: 'k', name: 'K umbenannt' }] }));
  assert.deepEqual(r.state.categories.map((c) => c.name).sort(), ['K umbenannt', 'Leo']);
});

t('Übernahme-Buchführung: der neuere Stand von /kalender zählt', () => {
  const B = st([], { leoImport: { v: 1, bekannt: {} } });
  const r = zusammenfuehren(B, st([], { leoImport: { v: 5, bekannt: { a: 'x' } } }), st([], { leoImport: { v: 3, bekannt: {} } }));
  assert.equal(r.state.leoImport.v, 5);
});

t('Ohne bekannte Basis: Vereinigung, bei Gleichstand Server', () => {
  const r = zusammenfuehren(undefined, st([ev('a', 'lokal'), ev('l', 'L')]), st([ev('a', 'fern'), ev('s', 'S')]));
  assert.deepEqual(titel(r.state), ['a:fern', 'l:L', 's:S']);
});

console.log(`\n${passed} Prüfungen bestanden.\n`);
