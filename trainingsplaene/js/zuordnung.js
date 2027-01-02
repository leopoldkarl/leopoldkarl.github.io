// zuordnung.js — welche Aktivität gehört zu welcher geplanten Einheit?
//
// Reine Funktionen. Die Zuordnung wird nirgends gespeichert, sondern bei jeder
// Änderung an Plan oder Aktivitäten neu bestimmt — verschiebt der Trainer eine
// Einheit, stimmt sie sofort wieder. Gespeichert werden nur Festlegungen von
// Hand; die gehen immer vor.
//
// Von selbst gehört zusammen, was dieselbe Sportart hat und „halbwegs passt“:
//   1. Am selben Tag: Dauer bzw. Distanz zwischen der Hälfte und dem Doppelten
//      des Geplanten. Ohne geplante Zahlen genügen Tag und Sportart.
//   2. Mehrere Aktivitäten für eine Einheit (Einlaufen, Hauptteil und Auslaufen
//      einzeln aufgezeichnet), wenn die Summe näher am Plan liegt.
//   3. Was dann noch offen ist, einen Tag früher oder später — aber nur, wenn
//      es auf ein Drittel genau passt.

const AM_TAG = Math.log(2);
const NEBENAN = Math.log(4 / 3);
const OHNE_ZAHLEN = 0.35;              // fester Abstand, wenn es nichts zu vergleichen gibt

export const istNotiz = (e) => e.sport === 'note';
const sek = (a) => a.moving || a.elapsed || 0;

const TAG = 86400000;
const tagNr = (ymd) => Math.round(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / TAG);

/**
 * Abstand zwischen Plan und Aktivitäten: 0 = genau getroffen, ln 2 = halb oder
 * doppelt so viel. Mittel aus Dauer und Distanz, soweit beides geplant ist.
 */
export function abstand(einheit, akts) {
  const teile = [];
  const s = akts.reduce((x, a) => x + sek(a), 0);
  const m = akts.reduce((x, a) => x + (a.dist || 0), 0);
  if (einheit.min > 0) teile.push(s > 0 ? Math.abs(Math.log(s / 60 / einheit.min)) : Infinity);
  if (einheit.km > 0 && m > 0) teile.push(Math.abs(Math.log(m / 1000 / einheit.km)));
  if (!teile.length) return OHNE_ZAHLEN;
  return teile.reduce((a, b) => a + b, 0) / teile.length;
}

const hatZahlen = (e) => e.min > 0 || e.km > 0;

/** Reihenfolge der Einheiten im Kalender: Tag, dann Platz am Tag. */
export const nachPlan = (a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0)
  || (a.pos ?? 0) - (b.pos ?? 0) || (a.id < b.id ? -1 : 1);

/**
 * @param {{id: string, tag: string, sport: string, min?: number, km?: number}[]} einheiten
 * @param {{id: string, day: string, cat: string, ts: number, moving?: number, dist?: number}[]} akts
 * @param {Map<string, string|null>} hand  Aktivität -> Einheit, null = ausdrücklich keine
 * @returns {{ zuAkt: Map<string, {einheit: object, hand: boolean}>, zuEinheit: Map<string, object[]> }}
 */
export function zuordnen(einheiten, akts, hand = new Map()) {
  // Feste Reihenfolge, damit bei Gleichstand auf jedem Gerät dasselbe herauskommt.
  einheiten = [...einheiten].sort(nachPlan);
  akts = [...akts].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
  const zuAkt = new Map();
  const zuEinheit = new Map();
  const byId = new Map(einheiten.map((e) => [e.id, e]));
  const verbinde = (e, a, vonHand = false) => {
    zuAkt.set(a.id, { einheit: e, hand: vonHand });
    if (!zuEinheit.has(e.id)) zuEinheit.set(e.id, []);
    zuEinheit.get(e.id).push(a);
  };

  // Festlegungen von Hand; zeigt eine auf eine gelöschte Einheit, gilt sie nicht mehr.
  const gesperrt = new Set();
  for (const a of akts) {
    if (!hand.has(a.id)) continue;
    const ziel = hand.get(a.id);
    if (ziel === null) gesperrt.add(a.id);
    else if (byId.has(ziel)) verbinde(byId.get(ziel), a, true);
  }
  const vonHand = new Set(zuEinheit.keys());

  const offenE = einheiten.filter((e) => !istNotiz(e) && !vonHand.has(e.id));
  const freieA = () => akts.filter((a) => !zuAkt.has(a.id) && !gesperrt.has(a.id));

  /** Beste Paare zuerst; bei Gleichstand entscheidet die Reihenfolge. */
  const paare = (versatz, grenze) => {
    const nachTag = new Map();
    for (const a of freieA()) {
      const k = `${tagNr(a.day)}|${a.cat}`;
      if (!nachTag.has(k)) nachTag.set(k, []);
      nachTag.get(k).push(a);
    }
    const liste = [];
    offenE.forEach((e, i) => {
      if (zuEinheit.has(e.id) || (versatz.some((v) => v) && !hatZahlen(e))) return;
      for (const v of versatz) {
        for (const a of nachTag.get(`${tagNr(e.tag) + v}|${e.sport}`) || []) {
          const d = abstand(e, [a]);
          if (d <= grenze) liste.push({ e, a, d, i });
        }
      }
    });
    liste.sort((x, y) => x.d - y.d || x.i - y.i || x.a.ts - y.a.ts);
    for (const { e, a } of liste) if (!zuEinheit.has(e.id) && !zuAkt.has(a.id)) verbinde(e, a);
  };

  paare([0], AM_TAG);

  // Aufgeteilte Aufzeichnungen: dazunehmen, solange die Summe besser passt.
  for (const e of offenE) {
    if (!hatZahlen(e)) continue;
    const dabei = [...(zuEinheit.get(e.id) || [])];
    const rest = freieA().filter((a) => a.day === e.tag && a.cat === e.sport).sort((a, b) => sek(b) - sek(a));
    const neu = [];
    let d = dabei.length ? abstand(e, dabei) : Infinity;
    for (const a of rest) {
      const mit = abstand(e, [...dabei, ...neu, a]);
      if (mit < d) { neu.push(a); d = mit; }
    }
    if (neu.length && d <= AM_TAG) for (const a of neu) verbinde(e, a);
  }

  paare([-1, 1], NEBENAN);

  for (const l of zuEinheit.values()) l.sort((a, b) => a.ts - b.ts);
  return { zuAkt, zuEinheit };
}

/**
 * Soll-Ist einer Einheit. `stufe`: 'gut' bis ±20 %, 'mittel' bis −50/+50 %,
 * sonst 'weit'; gemessen an der Dauer, ohne geplante Dauer an der Distanz.
 * Ohne Aktivität zählt, was von Hand abgehakt ist (`erl`); gibt es beides,
 * gilt die Aufzeichnung. Ohne eigene Angaben war es wie geplant.
 */
export function bilanz(einheit, akts, erl = null) {
  const vonHand = !akts.length && !!erl;
  const s = vonHand ? (erl.min ?? einheit.min ?? 0) * 60 : akts.reduce((x, a) => x + sek(a), 0);
  const m = vonHand ? (erl.km ?? einheit.km ?? 0) * 1000 : akts.reduce((x, a) => x + (a.dist || 0), 0);
  const quote = einheit.min > 0 ? s / 60 / einheit.min : einheit.km > 0 && m > 0 ? m / 1000 / einheit.km : null;
  const stufe = quote == null || (quote >= 0.8 && quote <= 1.2) ? 'gut' : quote >= 0.5 && quote <= 1.5 ? 'mittel' : 'weit';
  return { sek: s, dist: m, quote, stufe };
}

/**
 * Zustand einer Einheit am Tag `heute` (YYYY-MM-DD).
 * @returns {'notiz'|'gut'|'mittel'|'weit'|'offen'|'verpasst'}
 */
export function zustand(einheit, akts, heute, erl = null) {
  if (istNotiz(einheit)) return 'notiz';
  if (akts?.length || erl) return bilanz(einheit, akts || [], erl).stufe;
  return einheit.tag < heute ? 'verpasst' : 'offen';
}
