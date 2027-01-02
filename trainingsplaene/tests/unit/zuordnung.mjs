// zuordnung.mjs — Aktivitäten und geplante Einheiten zusammenbringen.

import assert from 'node:assert/strict';
import { zuordnen, abstand, bilanz, zustand } from '../../js/zuordnung.js';
import { t, fertig } from '../_pruefung.mjs';

const MO = '2027-01-04'; const DI = '2027-01-05'; const MI = '2027-01-06'; const DO = '2027-01-07';
const e = (id, tag, sport, min, km) => ({ id, tag, sport, min, km });
let ts = 0;
const a = (id, day, cat, min, km) => ({ id, day, cat, moving: min * 60, dist: km ? km * 1000 : undefined, ts: ts += 1 });
/** Ergebnis als 'a1>e1 a2>e1' zum leichten Vergleichen. */
const paare = (es, as, hand) => [...zuordnen(es, as, new Map(Object.entries(hand || {}))).zuAkt]
  .map(([k, v]) => `${k}>${v.einheit.id}`).sort().join(' ');

console.log('\n— Verknüpfung —');

await t('Gleicher Tag, gleiche Sportart, ungefähr gleiche Dauer', () => {
  assert.equal(paare([e('e1', DI, 'run', 60, 10)], [a('a1', DI, 'run', 55, 9.6)]), 'a1>e1');
});

await t('Andere Sportart passt nicht', () => {
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', DI, 'ride', 60, 25)]), '');
});

await t('Grenze am selben Tag: halb so viel ja, ein Viertel nein', () => {
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', DI, 'run', 31)]), 'a1>e1');
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', DI, 'run', 15)]), '');
  assert.equal(paare([e('e1', DI, 'ride', 180)], [a('a1', DI, 'ride', 12, 4)]), '');
});

await t('Ohne geplante Zahlen genügen Tag und Sportart', () => {
  assert.equal(paare([e('e1', DI, 'strength')], [a('a1', DI, 'strength', 40)]), 'a1>e1');
  assert.equal(paare([e('e1', DI, 'strength')], [a('a1', MI, 'strength', 40)]), '');
});

await t('Nur Distanz geplant; Aktivität ohne Distanz zählt über den Tag', () => {
  assert.equal(paare([e('e1', DI, 'swim', null, 2)], [a('a1', DI, 'swim', 50, 1.8)]), 'a1>e1');
  assert.equal(paare([e('e1', DI, 'ride', null, 40)], [a('a1', DI, 'ride', 60)]), 'a1>e1');
});

await t('Zwei Einheiten an einem Tag: jede bekommt die passendere', () => {
  const es = [e('kurz', DI, 'run', 30), e('lang', DI, 'run', 75)];
  assert.equal(paare(es, [a('a1', DI, 'run', 72), a('a2', DI, 'run', 33)]), 'a1>lang a2>kurz');
  assert.equal(paare(es, [a('a3', DI, 'run', 70)]), 'a3>lang');
});

await t('Getrennt aufgezeichnet: Einlaufen, Hauptteil, Auslaufen', () => {
  const as = [a('ein', DI, 'run', 15), a('haupt', DI, 'run', 40), a('aus', DI, 'run', 15)];
  assert.equal(paare([e('e1', DI, 'run', 75)], as), 'aus>e1 ein>e1 haupt>e1');
  // Auch wenn kein Teil allein reicht.
  const drei = [a('x1', DI, 'run', 30), a('x2', DI, 'run', 30), a('x3', DI, 'run', 30)];
  assert.equal(paare([e('e1', DI, 'run', 90)], drei), 'x1>e1 x2>e1 x3>e1');
});

await t('Ein zusätzlicher Lauf, der nicht dazugehört, bleibt frei', () => {
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', DI, 'run', 60), a('a2', DI, 'run', 45)]), 'a1>e1');
});

await t('Einen Tag verschoben: nur wenn es gut passt und der Tag selbst nichts bietet', () => {
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', MI, 'run', 58)]), 'a1>e1');
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', MO, 'run', 58)]), 'a1>e1');
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', MI, 'run', 35)]), '');
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', DO, 'run', 60)]), '');
  // Mittwoch hat eine eigene Einheit: die geht vor, Dienstag bleibt offen.
  const es = [e('di', DI, 'run', 60), e('mi', MI, 'run', 45)];
  assert.equal(paare(es, [a('a1', MI, 'run', 58)]), 'a1>mi');
});

await t('Von Hand geht vor — auch über Tage, Sportarten und „keine“ hinweg', () => {
  const es = [e('e1', DI, 'run', 60), e('e2', DO, 'run', 60)];
  const as = [a('a1', DI, 'run', 60), a('a2', DO, 'run', 60)];
  assert.equal(paare(es, as, { a1: null }), 'a2>e2');
  assert.equal(paare(es, as, { a1: 'e2', a2: 'e2' }), 'a1>e2 a2>e2');
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', DO, 'ride', 200, 90)], { a1: 'e1' }), 'a1>e1');
});

await t('Von Hand belegte Einheiten bekommen nichts von selbst dazu', () => {
  const as = [a('a1', MI, 'run', 20), a('a2', DI, 'run', 60)];
  assert.equal(paare([e('e1', DI, 'run', 60)], as, { a1: 'e1' }), 'a1>e1');
});

await t('Festlegung auf eine gelöschte Einheit: wieder automatisch', () => {
  assert.equal(paare([e('e1', DI, 'run', 60)], [a('a1', DI, 'run', 60)], { a1: 'gibtsnichtmehr' }), 'a1>e1');
});

await t('Notizen (Ruhetag) ziehen nichts an', () => {
  assert.equal(paare([e('ruhe', DI, 'note')], [a('a1', DI, 'other', 60)]), '');
});

await t('Über Monats-, Jahres- und Zeitumstellungsgrenzen', () => {
  assert.equal(paare([e('e1', '2026-12-31', 'run', 60)], [a('a1', '2027-01-01', 'run', 60)]), 'a1>e1');
  assert.equal(paare([e('e1', '2027-03-28', 'run', 60)], [a('a1', '2027-03-29', 'run', 60)]), 'a1>e1');
  assert.equal(paare([e('e1', '2028-02-28', 'run', 60)], [a('a1', '2028-02-29', 'run', 60)]), 'a1>e1');
});

await t('Das Ergebnis hängt nicht an der Reihenfolge der Eingaben', () => {
  const es = [e('e1', MO, 'run', 45), e('e2', DI, 'run', 60), e('e3', MI, 'run', 45), e('e4', DO, 'run', 90)];
  const as = [a('a1', DI, 'run', 44), a('a2', DI, 'run', 61), a('a3', DO, 'run', 88), a('a4', DO, 'run', 47)];
  const soll = paare(es, as);
  assert.equal(soll, 'a1>e1 a2>e2 a3>e4 a4>e3');
  assert.equal(paare([...es].reverse(), [...as].reverse()), soll);
});

await t('Soll-Ist und Zustand', () => {
  const x = e('e1', DI, 'run', 60, 10);
  const stufe = (min) => bilanz(x, [a('a', DI, 'run', min)]).stufe;
  assert.deepEqual([60, 49, 71, 45, 85, 25, 130].map(stufe), ['gut', 'gut', 'gut', 'mittel', 'mittel', 'weit', 'weit']);
  assert.equal(bilanz(x, [a('p', DI, 'run', 30, 5), a('q', DI, 'run', 30, 5)]).quote, 1);
  assert.equal(zustand(x, [], DI), 'offen');
  assert.equal(zustand(x, [], MI), 'verpasst');
  assert.equal(zustand(x, [a('a', DI, 'run', 60)], DO), 'gut');
  assert.equal(zustand(e('n', MO, 'note'), [], DO), 'notiz');
  assert.ok(abstand(x, [a('a', DI, 'run', 60, 10)]) < 1e-9);
});

await t('Von Hand abgehakt: wie geplant oder mit eigenen Zahlen; eine Aktivität geht vor', () => {
  const x = e('e1', DI, 'run', 60, 10);
  assert.deepEqual(bilanz(x, [], {}), { sek: 3600, dist: 10000, quote: 1, stufe: 'gut' });
  assert.equal(zustand(x, [], DO, {}), 'gut');
  assert.deepEqual(bilanz(x, [], { min: 40 }), { sek: 2400, dist: 10000, quote: 40 / 60, stufe: 'mittel' });
  assert.equal(bilanz(x, [a('a1', DI, 'run', 20, 3)], {}).stufe, 'weit');
  assert.equal(zustand(e('e2', DI, 'strength'), [], DO, { uebungen: [] }), 'gut');
  assert.equal(zustand(x, [], DO), 'verpasst');
});

fertig();
