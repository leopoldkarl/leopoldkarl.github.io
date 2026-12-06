// sophia.mjs — Übernahme von Leos Terminen in den gemeinsamen Kalender.

import assert from 'node:assert/strict';
import { migrate, normalizeEvent } from '../../js/store.js';
import { uebernehmen, istGeburtstag, fingerabdruck, kopieId } from '../../js/sophia.js';

let passed = 0;
function t(name, fn) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; }
}

const ev = (id, extra = {}) => normalizeEvent({
  id, title: `T ${id}`, start: '2026-12-07T10:00', end: '2026-12-07T11:00', category: 'forschung', ...extra,
});
const leo = (events, extra = {}) => migrate({ events, ...extra });
const gemeinsam = (events = [], extra = {}) => migrate({ events, ...extra });
/** Ergebnis anwenden wie die Seite: durch migrate, wie beim Speichern und Laden. */
const lauf = (ziel, quelle, v) => {
  const r = uebernehmen(ziel, quelle, v);
  return { ...r, ziel: r.state ? migrate(JSON.parse(JSON.stringify(r.state))) : ziel };
};

console.log('\n— Gemeinsamer Kalender: Übernahme aus /kalender —');

t('Geburtstage werden erkannt (Kategorie, Geburtsjahr, Kontakt-ID)', () => {
  assert.equal(istGeburtstag({ id: 'x', category: 'geburtstag' }), true);
  assert.equal(istGeburtstag({ id: 'x', category: 'privat', birthYear: 1990 }), true);
  assert.equal(istGeburtstag({ id: 'bday-0101-abc', category: 'privat' }), true);
  assert.equal(istGeburtstag({ id: 'x', category: 'privat', birthYear: null }), false);
});

t('Erste Übernahme: alle Termine außer Geburtstagen, eigene Termine bleiben', () => {
  const L = leo([ev('a'), ev('b', { category: 'geburtstag', allDay: true, start: '2026-12-08', end: '2026-12-08' })]);
  const G = gemeinsam([ev('sophia-1', { title: 'Kino' })]);
  const r = lauf(G, L, 5);
  assert.equal(r.neu, 1);
  assert.deepEqual(r.ziel.events.map((e) => e.id).sort(), ['leo-a', 'sophia-1']);
  const k = r.ziel.events.find((e) => e.id === kopieId('a'));
  assert.equal(k.title, 'T a');
  assert.equal(k.quelle.id, 'a');
  assert.equal(r.ziel.leoImport.v, 5);
});

t('Ein zweiter Lauf ohne Änderungen tut nichts', () => {
  const L = leo([ev('a')]);
  const r1 = lauf(gemeinsam(), L, 5);
  const r2 = uebernehmen(r1.ziel, L, 5);
  assert.equal(r2.state, null);
});

t('Bearbeitung im gemeinsamen Kalender bleibt, solange /kalender unverändert ist', () => {
  const L = leo([ev('a')]);
  const { ziel } = lauf(gemeinsam(), L, 5);
  const k = ziel.events.find((e) => e.id === 'leo-a');
  k.title = 'Von Sophia umbenannt';
  const r = uebernehmen(ziel, L, 6);
  const nach = r.state ? r.state : ziel;
  assert.equal(nach.events.find((e) => e.id === 'leo-a').title, 'Von Sophia umbenannt');
});

t('Änderung in /kalender überschreibt die Kopie', () => {
  const { ziel } = lauf(gemeinsam(), leo([ev('a')]), 5);
  ziel.events.find((e) => e.id === 'leo-a').title = 'Von Sophia umbenannt';
  const r = lauf(ziel, leo([ev('a', { start: '2026-12-07T14:00', end: '2026-12-07T15:00' })]), 6);
  assert.equal(r.geaendert, 1);
  const k = r.ziel.events.find((e) => e.id === 'leo-a');
  assert.equal(k.start, '2026-12-07T14:00');
  assert.equal(k.title, 'T a');
});

t('In /kalender gelöscht: Kopie verschwindet; eigene Termine bleiben', () => {
  const { ziel } = lauf(gemeinsam([ev('s1')]), leo([ev('a'), ev('b')]), 5);
  const r = lauf(ziel, leo([ev('b')]), 6);
  assert.equal(r.entfernt, 1);
  assert.deepEqual(r.ziel.events.map((e) => e.id).sort(), ['leo-b', 's1']);
});

t('Im gemeinsamen Kalender gelöscht: bleibt gelöscht, bis /kalender ihn ändert', () => {
  const L = leo([ev('a')]);
  const { ziel } = lauf(gemeinsam(), L, 5);
  ziel.events = ziel.events.filter((e) => e.id !== 'leo-a');
  const r1 = uebernehmen(ziel, L, 6);
  const z1 = r1.state ? migrate(r1.state) : ziel;
  assert.equal(z1.events.length, 0);
  const r2 = lauf(z1, leo([ev('a', { title: 'neu' })]), 7);
  assert.equal(r2.neu, 1);
  assert.equal(r2.ziel.events[0].title, 'neu');
});

t('Älterer Stand von /kalender überschreibt nichts', () => {
  const { ziel } = lauf(gemeinsam(), leo([ev('a', { title: 'neu' })]), 9);
  const r = uebernehmen(ziel, leo([ev('a', { title: 'alt' })]), 7);
  assert.equal(r.state, null);
  assert.match(r.grund, /älter/);
});

t('Leerer /kalender neben vorhandenen Kopien: nichts wird gelöscht', () => {
  const { ziel } = lauf(gemeinsam(), leo([ev('a')]), 5);
  const r = uebernehmen(ziel, leo([]), 5);
  assert.equal(r.state, null);
  assert.match(r.grund, /keine Termine/);
});

t('Kein Stand von /kalender auf dem Gerät: nichts passiert', () => {
  const r = uebernehmen(gemeinsam(), null, 0);
  assert.equal(r.state, null);
});

t('Fehlende Kategorien kommen mit, vorhandene bleiben unangetastet', () => {
  const L = leo([ev('a', { category: 'eigene' })], { categories: [{ id: 'eigene', name: 'Eigene', color: '#123456' }] });
  const G = gemeinsam([], { categories: [{ id: 'forschung', name: 'Arbeit', color: '#000000' }] });
  const r = lauf(G, L, 1);
  assert.ok(r.ziel.categories.some((c) => c.id === 'eigene' && c.color === '#123456'));
  assert.equal(r.ziel.categories.find((c) => c.id === 'forschung').name, 'Arbeit');
});

t('Serien und Ausnahmen werden mitgenommen; Plan-Angaben nicht', () => {
  const L = leo([ev('a', {
    rrule: { freq: 'WEEKLY', interval: 1, byDay: [1] }, exdates: ['2026-12-14'], plan: { kind: 'mathe' },
  })]);
  const k = lauf(gemeinsam(), L, 1).ziel.events[0];
  assert.equal(k.rrule.freq, 'WEEKLY');
  assert.deepEqual(k.exdates, ['2026-12-14']);
  assert.equal(k.plan, null);
});

t('Fingerabdruck hängt nur an den übernommenen Feldern', () => {
  assert.equal(fingerabdruck(ev('a')), fingerabdruck(ev('a', { plan: { kind: 'mathe' } })));
  assert.notEqual(fingerabdruck(ev('a')), fingerabdruck(ev('a', { notes: 'x' })));
});

t('Kopie und Buchführung überstehen Speichern und Laden', () => {
  const { ziel } = lauf(gemeinsam(), leo([ev('a')]), 3);
  const neu = migrate(JSON.parse(JSON.stringify(ziel)));
  assert.equal(neu.events[0].quelle.id, 'a');
  assert.equal(neu.leoImport.v, 3);
  assert.equal(Object.keys(neu.leoImport.bekannt).length, 1);
  // Leos eigener Kalender bekommt kein leoImport und keine quelle-Felder.
  const l = migrate({ events: [ev('x')] });
  assert.equal(l.leoImport, undefined);
  assert.equal('quelle' in l.events[0], false);
});

console.log(`\n${passed} Prüfungen bestanden.\n`);
