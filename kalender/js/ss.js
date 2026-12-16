// ss.js — SS („Simple and Stupid"): je Tag dieselben Felder.
//
// Bewusst ohne alles, was die anderen Seiten koennen: keine Uhrzeiten,
// keine Termine, kein Ziehen. Ein Feld ist ein Freitext und eine Zahl
// (investierte Stunden). Jedes Feld hat einen Namen (in der Tagesansicht
// oben im Kasten, in der Wochenansicht in der Randspalte) und eine
// Hinterlegung: die steht nur als Platzhalter im Textfeld und verschwindet,
// sobald man etwas eintraegt.

import { el } from './views.js';
import { WEEKDAY_SHORT, isoDow, sameDay, ymd } from './dates.js';

/**
 * Die Felder in ihrer Reihenfolge (Stand 16.12.2026).
 *
 * Die IDs sind Speicherschluessel: nicht umbenennen, sonst haengen alte
 * Eintraege an nichts mehr. Neue Felder einfach dazuschreiben; Namen und
 * Hinterlegungen sind frei aenderbar. Beim Umbau am 16.12.2026 haben die
 * Felder, die einem frueheren entsprechen, dessen ID behalten — dort stehen
 * die alten Eintraege jetzt: MR (vorher „MR inkl. T1 & L1"), Forschung 1 und
 * 2, MP (vorher „MP inkl. K/L"), AR (vorher „AR inkl. T2"), Lernblock 1
 * (vorher „Paper") und Lernblock 2 (vorher „Lektüre").
 */
export const SS_FELDER = [
  { id: 'sonstiges',  label: 'Sonstiges',    hinweis: 'Sonstiges' },
  { id: 'mr',         label: 'MR inkl. MA',  hinweis: 'Klo, Eisen, Zähne, Linsen, Morgenkraft, Kalte Dusche, Frühstück, Matheaufgaben' },
  { id: 'trainingF',  label: 'Training F',   hinweis: 'Frühtraining, Duschen, Frühstück II' },
  { id: 'forschung1', label: 'Forschung 1',  hinweis: 'Forschungsprojekt 1' },
  { id: 'forschung2', label: 'Forschung 2',  hinweis: 'Forschungsprojekt 2' },
  { id: 'trainingM',  label: 'Training M',   hinweis: 'Mittagstraining' },
  { id: 'mp',         label: 'MP',           hinweis: 'Duschen, Mittagessen, Nachrichten & Organisatorisches, Tagesrückblick & Planung, Nap' },
  { id: 'paper',      label: 'Lernblock 1',  hinweis: 'Tagesquiz, Paperwork' },
  { id: 'lektuere',   label: 'Lernblock 2',  hinweis: 'Lektüre, Fächer' },
  { id: 'trainingA',  label: 'Training A',   hinweis: 'Abendtraining' },
  { id: 'ar',         label: 'AR',           hinweis: 'Soziale Zeit, Lesen' },
];

/**
 * Stunden lesen: „1,5", „1.5", „1:30" (Stunden:Minuten), „90min" bzw.
 * „90 m" (Minuten). Leer = 0. Liefert `null`, wenn nichts davon passt.
 */
export function parseStunden(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, '').toLowerCase();
  if (!t) return 0;
  let m = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) + Number(m[2]) / 60;
  m = /^(\d+(?:[.,]\d+)?)(?:min|m)$/.exec(t);
  if (m) return Number(m[1].replace(',', '.')) / 60;
  m = /^(\d+(?:[.,]\d+)?)h?$/.exec(t);
  if (m) return Number(m[1].replace(',', '.'));
  return null;
}

/** 1.5 → „1,5"; ganze Zahlen ohne Komma, hoechstens zwei Nachkommastellen. */
export function fmtStunden(h) {
  if (!(h > 0)) return '0';
  const r = Math.round(h * 100) / 100;
  return String(r).replace('.', ',');
}

export function tagesSumme(tag) {
  return Object.values(tag || {}).reduce((s, f) => s + (Number(f.h) || 0), 0);
}

function feld(def, wert, key, { kompakt }) {
  const box = el('div', 'ss-box');
  box.dataset.ssfeld = def.id;
  if (wert.text || wert.h) box.classList.add('belegt');

  const ta = document.createElement('textarea');
  ta.className = 'ss-text';
  ta.rows = kompakt ? 2 : 3;
  ta.value = wert.text || '';
  // Zeilenumbruch im Platzhalter: Bezeichnung oben, Richtwert darunter, wie
  // auf dem Papier.
  ta.placeholder = def.hinweis || def.label;
  ta.dataset.ssday = key;
  ta.dataset.ssslot = def.id;
  ta.dataset.sspart = 'text';
  ta.setAttribute('aria-label', `${def.label} am ${key}`);
  ta.spellcheck = false;

  const fuss = el('label', 'ss-h');
  const h = document.createElement('input');
  h.type = 'text';
  h.inputMode = 'decimal';
  h.autocomplete = 'off';
  h.className = 'ss-hin';
  h.value = wert.h ? fmtStunden(wert.h) : '';
  h.placeholder = '–';
  h.dataset.ssday = key;
  h.dataset.ssslot = def.id;
  h.dataset.sspart = 'h';
  h.setAttribute('aria-label', `Investierte Stunden ${def.label} am ${key}`);
  fuss.append(h, el('span', 'ss-hu', 'h'));

  // In der Tagesansicht steht der Name im Kasten — die Hinterlegung nennt
  // ihn nicht, und sie verschwindet ohnehin beim Schreiben. In der Woche
  // traegt ihn die Randspalte.
  if (!kompakt) box.append(el('div', 'ss-name', def.label));
  box.append(ta, fuss);
  return box;
}

function kopf(tag, key, summe, { heute, gewaehlt }) {
  const head = el('div', 'ss-head');
  head.dataset.sskey = key;
  if (heute) head.classList.add('today');
  if (gewaehlt) head.classList.add('selected');
  const t = el('div', 'pl-col-title');
  t.dataset.ssgoto = key;
  t.append(el('span', 'dow', WEEKDAY_SHORT[isoDow(tag)]));
  t.append(el('span', 'num', String(tag.getDate())));
  head.append(t);
  const s = el('div', 'ss-sum', summe ? `${fmtStunden(summe)} h` : '');
  s.dataset.sssum = key;
  head.append(s);
  return head;
}

/**
 * @param {object} ctx
 * @param {'day'|'week'} ctx.ansicht
 * @param {Date[]} ctx.days        ein Tag (day) oder sieben (week)
 * @param {(ymd: string) => object} ctx.tagFor
 * @param {string} ctx.selected
 * @param {Date} ctx.today
 */
export function renderSS(ctx) {
  const woche = ctx.ansicht === 'week';
  const root = el('div', `ss-page ${woche ? 'week' : 'day'}`);

  const summen = ctx.days.map((d) => tagesSumme(ctx.tagFor(ymd(d))));
  const gesamt = summen.reduce((a, b) => a + b, 0);
  const bar = el('div', 'pl-bar');
  const st = el('span', 'pl-state', woche
    ? `${fmtStunden(gesamt)} h investiert in dieser Woche`
    : `${fmtStunden(gesamt)} h investiert`);
  st.dataset.sstotal = '';
  bar.append(st);
  root.append(bar);

  // Ein Raster mit einer Zeile je Feld: so stehen gleiche Felder der Woche
  // nebeneinander, und eine Zeile ist so hoch wie ihr laengster Eintrag.
  const grid = el('div', 'ss-grid');
  grid.dataset.ssgrid = ctx.ansicht;
  grid.style.setProperty('--tage', String(ctx.days.length));

  if (woche) {
    // Linke Randspalte: in der Woche verschwinden die Platzhalter in den
    // gefuellten Feldern, die Zeile sagt dann trotzdem noch, was sie ist.
    grid.append(el('div', 'ss-corner'));
  }
  ctx.days.forEach((d, i) => {
    const key = ymd(d);
    grid.append(kopf(d, key, summen[i], {
      heute: sameDay(d, ctx.today), gewaehlt: woche && key === ctx.selected,
    }));
  });

  for (const def of SS_FELDER) {
    if (woche) {
      const summe = ctx.days.reduce((s, d) => s + (Number(ctx.tagFor(ymd(d))[def.id]?.h) || 0), 0);
      const lab = el('div', 'ss-rowlabel');
      lab.append(el('span', 'ss-rowname', def.label));
      const z = el('span', 'ss-rowsum', summe ? `${fmtStunden(summe)} h` : '');
      z.dataset.ssrowsum = def.id;
      if (!summe) z.classList.add('soll');
      lab.append(z);
      grid.append(lab);
    }
    for (const d of ctx.days) {
      const key = ymd(d);
      grid.append(feld(def, ctx.tagFor(key)[def.id] || {}, key, { kompakt: woche }));
    }
  }
  root.append(grid);
  return root;
}
