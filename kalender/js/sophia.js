// sophia.js — Leos Termine in den gemeinsamen Kalender uebernehmen.
//
// Richtung: nur von /kalender nach /kalender-mit-sophia. Uebernommen werden
// alle Termine ausser Geburtstagen, als bearbeitbare Kopien. Die Regeln:
//
//   * Neu in /kalender            -> Kopie anlegen.
//   * In /kalender geaendert      -> Kopie wird ueberschrieben (auch wenn sie
//                                    im gemeinsamen Kalender bearbeitet war).
//   * Unveraendert in /kalender   -> Kopie bleibt, wie sie ist; Bearbeitungen
//                                    im gemeinsamen Kalender bleiben stehen.
//   * In /kalender geloescht      -> Kopie wird geloescht.
//   * Kopie im gemeinsamen Kalender geloescht -> bleibt geloescht, bis der
//                                    Termin in /kalender wieder geaendert wird.
//
// „Geaendert" heisst: der Fingerabdruck der uebernommenen Felder weicht von
// dem ab, der bei der letzten Uebernahme notiert wurde. Notiert wird je Kopie
// in `quelle` und fuer alle bekannten Termine in `leoImport.bekannt` — Letzteres
// unterscheidet „von Sophia geloescht" von „noch nie uebernommen".
//
// Gegen Rueckschritte: jede Uebernahme nennt die Version von Leos Stand, aus
// der sie stammt (`leoImport.v`). Ein Geraet mit aelterem Stand uebernimmt
// nichts — sonst koennte ein lange nicht geoeffneter Laptop neuere
// Aenderungen mit alten ueberschreiben.
//
// Reine Funktionen: kein DOM, kein Speicher. Die Seite ruft `uebernehmen` auf
// und schreibt das Ergebnis ueber den Store.

/** Geburtstage (Kontakte-Import oder Kategorie) bleiben draussen. */
export function istGeburtstag(ev) {
  return ev.category === 'geburtstag'
    || Number.isInteger(ev.birthYear)
    || String(ev.id || '').startsWith('bday-');
}

const FELDER = ['title', 'start', 'end', 'allDay', 'category', 'notes', 'rrule', 'exdates'];

/** Die Felder, die uebernommen werden — und nur diese. */
export function kopieFelder(ev) {
  const out = {};
  for (const k of FELDER) if (ev[k] !== undefined) out[k] = ev[k];
  return JSON.parse(JSON.stringify(out));
}

/**
 * Fingerabdruck: eine kurze Pruefsumme ueber die uebernommenen Felder in fester
 * Reihenfolge. Kein Kryptohash noetig — es geht nur um „gleich oder nicht".
 */
export function fingerabdruck(ev) {
  const felder = kopieFelder(ev);
  const text = JSON.stringify(FELDER.map((k) => felder[k] ?? null));
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 + c, 2654435761);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

export const kopieId = (leoId) => `leo-${leoId}`;

/**
 * @param {object} ziel     Zustand des gemeinsamen Kalenders (wird nicht veraendert)
 * @param {object} quelle   Leos Zustand
 * @param {number} version  Version von Leos Stand (Server-Version; 0 ohne Abgleich)
 * @returns {{state: object|null, neu: number, geaendert: number, entfernt: number, grund?: string}}
 *          `state: null` heisst: nichts zu tun.
 */
export function uebernehmen(ziel, quelle, version) {
  const imp = ziel.leoImport || { v: 0, bekannt: {} };
  const leer = { state: null, neu: 0, geaendert: 0, entfernt: 0 };
  if (!quelle || !Array.isArray(quelle.events)) return { ...leer, grund: 'Kein Stand von /kalender auf diesem Gerät.' };
  if (version < imp.v) {
    return { ...leer, grund: `Der Stand von /kalender auf diesem Gerät ist älter (Version ${version}) als der zuletzt übernommene (${imp.v}).` };
  }

  const leo = quelle.events.filter((e) => e && e.id && !istGeburtstag(e));
  // Ein leerer Leo-Stand neben vorhandenen Kopien ist fast sicher ein fremder
  // oder frisch angelegter Speicher, kein echtes „alles geloescht".
  const kopien = ziel.events.filter((e) => e.quelle && e.quelle.id);
  if (!leo.length && kopien.length) {
    return { ...leer, grund: 'In /kalender stehen auf diesem Gerät keine Termine — Übernahme ausgesetzt.' };
  }

  const leoIds = new Map(leo.map((e) => [e.id, e]));
  const kopieVon = new Map(kopien.map((e) => [e.quelle.id, e]));
  const events = [];
  let neu = 0; let geaendert = 0; let entfernt = 0;

  // Bestehende Termine durchgehen: eigene bleiben, Kopien werden geprueft.
  for (const ev of ziel.events) {
    if (!ev.quelle || !ev.quelle.id) { events.push(ev); continue; }
    const src = leoIds.get(ev.quelle.id);
    if (!src) { entfernt += 1; continue; }             // in /kalender geloescht
    const fp = fingerabdruck(src);
    if (fp === ev.quelle.fp) { events.push(ev); continue; }
    events.push({ ...ev, ...kopieFelder(src), quelle: { id: src.id, fp } });
    geaendert += 1;
  }

  // Neue Termine aus /kalender.
  const bekannt = {};
  for (const src of leo) {
    const fp = fingerabdruck(src);
    if (kopieVon.has(src.id)) { bekannt[src.id] = fp; continue; }
    if (imp.bekannt[src.id] === fp) { bekannt[src.id] = fp; continue; }   // hier geloescht, dort unveraendert
    events.push({
      ...kopieFelder(src),
      id: kopieId(src.id),
      rrule: src.rrule ?? null,
      exdates: Array.isArray(src.exdates) ? [...src.exdates] : [],
      birthYear: null,
      plan: null,
      quelle: { id: src.id, fp },
    });
    bekannt[src.id] = fp;
    neu += 1;
  }

  // Kategorien, die es im gemeinsamen Kalender noch nicht gibt.
  const kats = [...ziel.categories];
  const katIds = new Set(kats.map((c) => c.id));
  let katNeu = 0;
  for (const src of leo) {
    if (katIds.has(src.category)) continue;
    const def = (quelle.categories || []).find((c) => c.id === src.category);
    if (def) { kats.push({ ...def }); katIds.add(def.id); katNeu += 1; }
  }

  const bekanntGleich = JSON.stringify(Object.entries(bekannt).sort())
    === JSON.stringify(Object.entries(imp.bekannt || {}).sort());
  if (!neu && !geaendert && !entfernt && !katNeu && bekanntGleich && imp.v === version) {
    return leer;
  }
  return {
    state: { ...ziel, events, categories: kats, leoImport: { v: version, bekannt } },
    neu, geaendert, entfernt,
  };
}
