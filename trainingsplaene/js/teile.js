// teile.js — gemeinsame Bausteine der Seite: Eingaben lesen, Dialoge, Meldungen.

import { h } from '../../training/js/charts.js';
import * as F from '../../training/js/format.js';
import { CATS, CAT_LABEL } from '../../training/js/model.js';
import { Hinweis } from './api.js';

/** Sportarten im Plan: die von /training und dazu Notizen (Ruhetag, Hinweise). */
export const SPORTARTEN = [...CATS, 'note'];
export const SPORTNAME = { ...CAT_LABEL, note: 'Notiz' };
export const INTENSITAET = { locker: 'locker', schwelle: 'Schwelle', hart: 'hart' };

/* ------------------------------------------------------------------ */
/* Zahlen                                                              */
/* ------------------------------------------------------------------ */

// Zwischen Zahl und Einheit ein geschütztes Leerzeichen: in den schmalen
// Spalten des Kalenders soll „15 km“ nicht auseinanderbrechen.
const NB = '\u00a0';

/** Minuten -> „45 min“, „1:15 h“ */
export function dauer(min) {
  const m = Math.round(min);
  return m < 60 ? `${m}${NB}min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}${NB}h`;
}

/** „60“, „1:15“, „1h15“, „1,5 h“, „90 min“ -> Minuten; '' -> null; Unlesbares -> undefined */
export function leseDauer(text) {
  const s = String(text).trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  let m = /^(\d{1,2}):([0-5]\d)h?$/.exec(s);
  if (m) return +m[1] * 60 + +m[2] || null;
  m = /^(\d+(?:[.,]\d+)?)(?:h|std\.?)(?:([0-5]?\d)(?:min|m|')?)?$/.exec(s);
  if (m) return Math.round(Number(m[1].replace(',', '.')) * 60) + Number(m[2] || 0) || null;
  m = /^(\d{1,4})(?:min|m|')?$/.exec(s);
  return m ? +m[1] || null : undefined;
}

/** „12,5“, „12.5 km“, „400 m“ -> Kilometer; '' -> null; Unlesbares -> undefined */
export function leseKm(text) {
  const s = String(text).trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  const m = /^(\d{1,4}(?:[.,]\d{1,3})?)(km|m)?$/.exec(s);
  if (!m) return undefined;
  return Number(m[1].replace(',', '.')) / (m[2] === 'm' ? 1000 : 1) || null;
}

export const kmText = (km) => `${F.num(km, Number.isInteger(km) ? 0 : 1)}${NB}km`;

/** ['1:00 h', '10 km', 'locker'], bei Kraft auch '5 Übungen' */
export const sollTeile = (e) => [e.min && dauer(e.min), e.km && kmText(e.km), INTENSITAET[e.int],
  e.uebungen?.length && (e.uebungen.length === 1 ? `1${NB}Übung` : `${e.uebungen.length}${NB}Übungen`)].filter(Boolean);
/** ['58 min', '10,2 km'] */
export const istTeile = ({ sek, dist }) => [sek > 0 && dauer(sek / 60), dist >= 100 && kmText(Math.round(dist / 100) / 10)].filter(Boolean);
export const sollText = (e) => sollTeile(e).join(' · ');
export const istText = (b) => istTeile(b).join(' · ');
/** „−25 %“, wenn es nennenswert abweicht */
export const abweichung = (b) => (b.stufe === 'gut' ? '' : `${F.signed(Math.round((b.quote - 1) * 100))}${NB}%`);

export const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const wochentag = (ymd) => WOCHENTAGE[(F.localDate(ymd).getDay() + 6) % 7];
/** '2027-01-05' -> „Di, 5. Jän.“ */
export function tagKurz(ymd) {
  const d = F.localDate(ymd);
  return `${wochentag(ymd)}, ${d.getDate()}. ${F.MON[d.getMonth()]}`;
}

/** Wie el.replaceChildren, übergeht aber null und false. */
export const fuelle = (el, ...inhalt) => el.replaceChildren(...inhalt.flat().filter((x) => x != null && x !== false));

/* ------------------------------------------------------------------ */
/* Dialoge und Meldungen                                               */
/* ------------------------------------------------------------------ */

/** Modales Fenster; schließt mit Esc, entfernt sich beim Schließen selbst. */
export function dialog(titel, inhalt, { klasse = '', beimSchliessen } = {}) {
  const el = h('dialog', { class: `dlg ${klasse}`, 'aria-label': titel }, h('h2', { text: titel }), inhalt);
  el.addEventListener('close', () => { el.remove(); beimSchliessen?.(); });
  document.body.append(el);
  el.showModal();
  return el;
}

/** Ja/Nein-Frage; löst mit true/false auf. */
export function frage(titel, text, ja, { gefahr = false } = {}) {
  return new Promise((ok) => {
    let antwort = false;
    const el = dialog(titel, h('div', {}, h('p', { class: 'note', text }),
      h('div', { class: 'dlg-foot' }, h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn', text: 'Abbrechen', onclick: () => el.close() }),
        h('button', { type: 'button', class: `btn ${gefahr ? 'gefahr' : 'primary'}`, text: ja, onclick: () => { antwort = true; el.close(); } }))),
    { beimSchliessen: () => ok(antwort) });
  });
}

let toast = null;
let toastAus = 0;
/** Kurze Meldung unten; mit `knopf` auch zum Rückgängigmachen. */
export function meldung(text, { fehler = false, knopf = null, beiKlick = null } = {}) {
  toast?.remove();
  clearTimeout(toastAus);
  const weg = () => { toast?.remove(); toast = null; };
  toast = h('div', { class: `tp-toast${fehler ? ' fehler' : ''}`, role: fehler ? 'alert' : 'status' }, h('span', { text }),
    knopf ? h('button', { type: 'button', class: 'mini-btn', text: knopf, onclick: () => { weg(); beiKlick(); } }) : null);
  document.body.append(toast);
  toastAus = setTimeout(weg, knopf || fehler ? 8000 : 3500);
}

/** Text zum Anzeigen; Unerwartetes kommt zusätzlich in die Konsole. */
export function fehlertext(e) {
  if (e instanceof Hinweis) return e.message;
  console.error(e);
  return `Unerwarteter Fehler (${e?.message || e})`;
}
