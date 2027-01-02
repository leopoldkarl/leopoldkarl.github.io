// einheit.js — eine geplante Einheit ansehen, bearbeiten, abhaken, verknüpfen.

import { h } from '../../training/js/charts.js';
import * as F from '../../training/js/format.js';
import { activityRow, card, catColor, sportTag } from '../../training/js/ui.js';
import { bilanz, istNotiz, nachPlan } from './zuordnung.js';
import { Hinweis } from './api.js';
import {
  SPORTARTEN, SPORTNAME, INTENSITAET, dialog, meldung, fehlertext, fuelle, leseDauer, leseKm, dauer, sollTeile, sollText, istText,
  abweichung, tagKurz,
} from './teile.js';
import { uebungenEingabe, uebungenTabelle } from './uebungen.js';

const feld = (name, el) => h('label', { class: 'fld' }, h('span', { text: name }), el);
const dauerFeld = (min) => h('input', { class: 'input', type: 'text', inputmode: 'text', autocomplete: 'off', placeholder: 'z. B. 60 oder 1:15', value: min ? dauer(min).replace(/\s(min|h)$/, '') : '' });
const kmFeld = (km) => h('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'z. B. 12,5', value: km ? String(km).replace('.', ',') : '' });

/** Dauer und Distanz aus den Feldern; wirft bei Unlesbarem. */
function leseZahlen(min, km) {
  const m = leseDauer(min.value);
  if (m === undefined) { min.focus(); throw new Hinweis('Die Dauer ist nicht lesbar: 60, 1:15 oder 1,5 h.'); }
  const k = leseKm(km.value);
  if (k === undefined) { km.focus(); throw new Hinweis('Die Distanz ist nicht lesbar: 12,5 oder 400 m.'); }
  return [m, k];
}

/**
 * Absenden eines Formulars: erst lesen, dann speichern. Schlägt etwas fehl,
 * bleibt das Fenster mit allem Getippten offen.
 */
function absenden(el, ok, fehler, lies, speichere) {
  return async (ev) => {
    ev.preventDefault();
    if (ok.disabled) return;
    fehler.textContent = '';
    let wert;
    try { wert = lies(); } catch (e) { fehler.textContent = fehlertext(e); return; }
    ok.disabled = true;
    try { await speichere(wert); el().close(); } catch (e) {
      ok.disabled = false;
      fehler.textContent = `Nicht gespeichert: ${fehlertext(e)}`;
      if (!el().open) meldung(fehler.textContent, { fehler: true });      // inzwischen geschlossen
    }
  };
}

/* ------------------------------------------------------------------ */
/* Was wirklich gemacht wurde                                          */
/* ------------------------------------------------------------------ */

/**
 * @param {object} o
 * @param {string} o.id         Einheit, oder Aktivität ohne Einheit
 * @param {object} [o.soll]     die Einheit; ihre Werte stehen zum Ändern schon da
 * @param {boolean} o.zahlen    auch Dauer und Distanz (ohne Aktivität)
 * @param {boolean} o.kraft     auch Übungen
 */
function protokollDialog(hol, { id, soll = {}, zahlen, kraft }, danach) {
  const alt = hol().erledigt.get(id);
  const min = dauerFeld(alt?.min ?? soll.min);
  const km = kmFeld(alt?.km ?? soll.km);
  const start = alt?.uebungen || soll.uebungen || [];
  const uebungen = kraft ? uebungenEingabe(start.length ? start : [{}], hol().uebungsnamen()) : null;
  const fehler = h('p', { class: 'form-error', role: 'alert' });
  const ok = h('button', { type: 'submit', class: 'btn primary', text: 'Speichern' });
  const lies = () => {
    // Bleibt in dem, was eine Aktivität schon weiß, beim alten Stand.
    const [m, k] = zahlen ? leseZahlen(min, km) : [alt?.min ?? null, alt?.km ?? null];
    const wert = {};
    if (m != null && m !== soll.min) wert.min = m;
    if (k != null && k !== soll.km) wert.km = k;
    const u = uebungen?.lies();
    if (u?.length) wert.uebungen = u;
    return wert;
  };
  const el = dialog(kraft ? 'Gemachte Übungen' : 'Tatsächlich gemacht', h('form', {
    onsubmit: absenden(() => el, ok, fehler, lies, async (wert) => { await hol().protokolliere(id, wert); danach?.(); }),
  },
  zahlen ? h('div', { class: 'tp-zahlen' }, feld('Dauer', min), kraft ? null : feld('Distanz (km)', km)) : null,
  uebungen ? h('div', { class: 'fld', role: 'group', 'aria-label': 'Übungen' }, h('span', { text: 'Übungen' }), uebungen.el) : null,
  fehler,
  h('div', { class: 'dlg-foot' }, h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn', text: 'Abbrechen', onclick: () => el.close() }), ok)), { klasse: 'tp-einheit' });
  // Steht schon alles da, soll am Handy nicht gleich die Tastatur aufgehen.
  if (zahlen || start.length) { const kopf = el.querySelector('h2'); kopf.tabIndex = -1; kopf.focus(); }
}

/* ------------------------------------------------------------------ */
/* Verknüpfung                                                         */
/* ------------------------------------------------------------------ */

const tage = (a, b) => Math.abs((F.localDate(a) - F.localDate(b)) / 86400000);

/** Was zu einer Einheit gemacht wurde: Aktivitäten, Häkchen, Übungen. */
function erledigtTeil(e, hol, schliesse) {
  const kraft = e.sport === 'strength';
  const host = h('div', { class: 'tp-verknuepft' });
  const zeichne = () => {
    const ctx = hol();
    const dabei = ctx.zuordnung.zuEinheit.get(e.id) || [];
    const erl = ctx.erledigt.get(e.id);
    const b = dabei.length || erl ? bilanz(e, dabei, erl) : null;
    const trageEin = (text, klasse) => h('button', { type: 'button', class: klasse, text,
      onclick: () => protokollDialog(hol, { id: e.id, soll: e, zahlen: !dabei.length, kraft }, zeichne) });
    const hake = async (ev) => { ev.target.disabled = true; await ctx.hake(e); zeichne(); };
    // Zur Auswahl: dieselbe Woche ringsum, gleiche Sportart zuerst.
    const weitere = ctx.model.acts.filter((a) => !dabei.includes(a) && tage(a.day, e.tag) <= 7)
      .sort((x, y) => (y.cat === e.sport) - (x.cat === e.sport) || tage(x.day, e.tag) - tage(y.day, e.tag) || x.ts - y.ts);
    const wahl = weitere.length ? h('select', { class: 'input', 'aria-label': 'Aktivität verknüpfen' },
      h('option', { value: '', text: dabei.length ? 'Weitere Aktivität dazunehmen …' : 'Aktivität von Hand verknüpfen …' }),
      weitere.map((a) => h('option', { value: a.id, text: `${tagKurz(a.day)} · ${a.name} · ${istText({ sek: a.moving || a.elapsed || 0, dist: a.dist || 0 })}` }))) : null;
    wahl?.addEventListener('change', async () => {
      if (!wahl.value) return;
      wahl.disabled = true;
      // Was schon automatisch dabei ist, mit festhalten: von Hand belegte
      // Einheiten bekommen sonst nichts mehr von selbst.
      await ctx.verknuepfe([...dabei.map((a) => [a.id, e.id]), [wahl.value, e.id]]);
      zeichne();
    });
    const ist = erl?.uebungen;
    fuelle(host,
      // Der Trainer hat die geplanten Übungen schon oben im Formular.
      kraft && (ist || !ctx.darfPlanen) ? uebungenTabelle(e.uebungen, ist) : null,
      h('h3', { text: dabei.length ? 'Aktivität' : 'Erledigt?' }),
      b && dabei.length ? h('p', { class: `tp-bilanz ${b.stufe}` }, h('b', { text: istText(b) }), e.min || e.km ? ` statt ${sollTeile({ min: e.min, km: e.km }).join(' · ')}` : '', abweichung(b) ? ` (${abweichung(b)})` : '') : null,
      b && !dabei.length ? h('p', { class: `tp-bilanz ${b.stufe}` }, 'Von Hand abgehakt: ',
        erl.min != null || erl.km != null ? h('b', { text: istText(b) }) : ist ? 'mit den Übungen oben' : 'wie geplant', abweichung(b) ? ` (${abweichung(b)})` : '') : null,
      dabei.length ? null : h('div', { class: 'tp-haken' },
        erl ? trageEin('Ändern', 'btn') : h('button', { type: 'button', class: `btn${ctx.darfPlanen ? '' : ' primary'}`, text: 'Abhaken', onclick: hake }),
        erl ? h('button', { type: 'button', class: 'btn', text: 'Häkchen entfernen', onclick: hake })
          : trageEin(kraft ? 'Übungen eintragen …' : 'Mit anderen Werten …', 'btn')),
      dabei.length && kraft ? h('div', { class: 'tp-haken' }, trageEin(ist ? 'Übungen ändern' : 'Übungen eintragen', 'btn')) : null,
      dabei.map((a) => {
        const zeile = activityRow(a);
        zeile.addEventListener('click', schliesse);
        return h('div', { class: 'tp-aktzeile' }, zeile,
          h('button', { type: 'button', class: 'mini-btn small', text: 'Lösen', title: 'Gehört nicht zu dieser Einheit',
            onclick: async (ev) => { ev.target.disabled = true; await ctx.verknuepfe([[a.id, null]]); zeichne(); } }));
      }),
      wahl);
  };
  zeichne();
  return host;
}

/** Karte auf der Seite einer Aktivität: wozu sie gehört, mit Auswahl. */
export function geplantKarte(a, ctx) {
  const v = ctx.zuordnung.zuAkt.get(a.id);
  const hand = ctx.hand.get(a.id);
  const e = v?.einheit;
  const wahl = h('select', { class: 'input', 'aria-label': 'Verknüpfung' },
    h('option', { value: 'auto', text: 'Automatisch zuordnen' }),
    h('option', { value: 'keine', text: 'Mit keiner Einheit verknüpfen' }),
    ctx.einheiten.filter((x) => !istNotiz(x) && (tage(x.tag, a.day) <= 10 || x.id === e?.id)).sort(nachPlan)
      .map((x) => h('option', { value: x.id, text: [tagKurz(x.tag), x.titel, sollText(x)].filter(Boolean).join(' · ') })));
  wahl.value = hand === undefined || (hand && !v) ? 'auto' : hand === null ? 'keine' : hand;
  wahl.addEventListener('change', () => ctx.verknuepfe([[a.id, wahl.value === 'auto' ? undefined : wahl.value === 'keine' ? null : wahl.value]]));
  const alle = e ? ctx.zuordnung.zuEinheit.get(e.id) : [];
  const b = e ? bilanz(e, alle) : null;
  return card('Geplantes Training', h('div', {},
    e ? h('div', { class: 'tp-geplant' },
      h('button', { type: 'button', class: 'tp-link', text: e.titel, onclick: () => ctx.oeffne(e) }),
      h('span', { class: 'muted', text: [tagKurz(e.tag), sollText(e)].filter(Boolean).join(' · ') }),
      e.text ? h('p', { class: 'eh-text', text: e.text }) : null,
      e.sport === 'strength' ? uebungenTabelle(e.uebungen, ctx.erledigt.get(e.id)?.uebungen) : null,
      h('p', { class: `tp-bilanz ${b.stufe}` }, 'Ist ', h('b', { text: istText(b) }), abweichung(b) ? ` (${abweichung(b)})` : '',
        alle.length > 1 ? ` aus ${alle.length} Aktivitäten` : ''))
      : h('p', { class: 'muted', text: hand === null ? 'Bewusst mit keiner Einheit verknüpft.' : 'Zu dieser Aktivität passt keine geplante Einheit.' }),
    h('label', { class: 'tp-wahl' }, h('span', { class: 'muted', text: 'Verknüpfung' }), wahl)));
}

/** Krafttraining ohne Einheit: die Übungen hängen dann an der Aktivität. */
export function uebungenKarte(a, ctx) {
  if (a.cat !== 'strength' || ctx.zuordnung.zuAkt.has(a.id)) return null;
  const ist = ctx.erledigt.get(a.id)?.uebungen;
  return card('Übungen', h('div', {}, uebungenTabelle(null, ist) || h('p', { class: 'muted', text: 'Noch nichts eingetragen.' }),
    h('div', { class: 'tp-haken' }, h('button', { type: 'button', class: 'mini-btn', text: ist ? 'Ändern' : 'Eintragen',
      onclick: () => protokollDialog(() => ctx, { id: a.id, zahlen: false, kraft: true }) }))));
}

/* ------------------------------------------------------------------ */
/* Ansehen (Athlet)                                                    */
/* ------------------------------------------------------------------ */

function ansehen(e, hol) {
  const soll = sollText(e);
  const el = dialog(e.titel, h('div', {},
    h('div', { class: 'tp-kopfzeile' },
      istNotiz(e) ? null : sportTag({ cat: e.sport }), h('span', { text: F.dateLong(e.tag) }), soll ? h('b', { text: soll }) : null),
    e.text ? h('p', { class: 'eh-text gross', text: e.text }) : null,
    istNotiz(e) ? null : erledigtTeil(e, hol, () => el.close()),
    h('div', { class: 'dlg-foot' }, h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'btn', text: 'Schließen', onclick: () => el.close() }))),
  { klasse: 'tp-einheit' });
}

/* ------------------------------------------------------------------ */
/* Bearbeiten (Trainer)                                                */
/* ------------------------------------------------------------------ */

function bearbeiten(e, hol) {
  const neu = !e.id;
  let sport = e.sport;
  let int = e.int || null;
  const titel = h('input', { class: 'input', type: 'text', maxlength: 120, autocomplete: 'off', value: e.titel || '' });
  const datum = h('input', { class: 'input', type: 'date', required: true, value: e.tag });
  const min = dauerFeld(e.min);
  const km = kmFeld(e.km);
  const uebungen = uebungenEingabe(e.uebungen, hol().uebungsnamen());
  const uebungsfeld = h('div', { class: 'fld', role: 'group', 'aria-label': 'Übungen' }, h('span', { text: 'Übungen' }), uebungen.el);
  const text = h('textarea', { class: 'input', rows: 5, maxlength: 4000, placeholder: 'Ablauf, Pausen, Hinweise …' });
  text.value = e.text || '';
  const fehler = h('p', { class: 'form-error', role: 'alert' });

  const sportwahl = h('div', { class: 'tp-sportwahl', role: 'group', 'aria-label': 'Sportart' });
  const intwahl = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Intensität' });
  const zahlen = h('div', { class: 'tp-zahlen' }, feld('Dauer', min), feld('Distanz (km)', km),
    h('div', { class: 'fld' }, h('span', { text: 'Intensität' }), intwahl));
  const malen = () => {
    sportwahl.replaceChildren(...SPORTARTEN.map((s) => h('button', {
      type: 'button', class: `chip${s === sport ? ' active' : ''}`, 'aria-pressed': String(s === sport), onclick: () => { sport = s; malen(); },
    }, h('span', { class: 'sport-dot', style: { background: catColor(s) } }), SPORTNAME[s])));
    intwahl.replaceChildren(...Object.entries(INTENSITAET).map(([k, name]) => h('button', {
      type: 'button', 'aria-pressed': String(k === int), text: name, onclick: () => { int = int === k ? null : k; malen(); },
    })));
    zahlen.hidden = sport === 'note';
    km.closest('.fld').hidden = sport === 'strength';
    uebungsfeld.hidden = sport !== 'strength';
    titel.placeholder = sport === 'note' ? 'z. B. Ruhetag' : `z. B. ${{ run: 'Dauerlauf', ride: 'Grundlagenfahrt', swim: 'Technik', strength: 'Rumpfkraft', other: 'Wandern' }[sport]}`;
  };
  malen();

  const ok = h('button', { type: 'submit', class: 'btn primary', text: neu ? 'Eintragen' : 'Speichern' });
  const lies = () => {
    const [m, k] = sport === 'note' ? [] : leseZahlen(min, sport === 'strength' ? { value: '' } : km);
    if (!datum.value) { datum.focus(); throw new Hinweis('Das Datum fehlt.'); }
    const wert = { tag: datum.value, sport, titel: titel.value.trim() || SPORTNAME[sport], text: text.value.trim() || null };
    if (sport !== 'note') Object.assign(wert, { min: m, km: sport === 'strength' ? null : k, int });
    if (sport === 'strength') { const u = uebungen.lies(); if (u.length) wert.uebungen = u; }
    return wert;
  };
  const speichern = absenden(() => el, ok, fehler, lies, (wert) => hol().speichere(e, wert));

  const form = h('form', { onsubmit: speichern },
    sportwahl, feld('Titel', titel), zahlen, uebungsfeld, feld('Beschreibung', text), feld('Datum', datum), fehler,
    h('div', { class: 'dlg-foot' },
      neu ? null : h('button', { type: 'button', class: 'btn gefahr', text: 'Löschen', onclick: () => { el.close(); hol().loesche(e); } }),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', text: 'Abbrechen', onclick: () => el.close() }),
      ok));
  text.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) speichern(ev); });

  const el = dialog(neu ? 'Neue Einheit' : 'Einheit bearbeiten',
    h('div', {}, form, neu || istNotiz(e) ? null : erledigtTeil(e, hol, () => el.close())), { klasse: 'tp-einheit' });
  titel.focus();
}

/**
 * @param {object} e   Einheit; ohne `id` eine neue, dann mit `kennung`
 * @param {() => object} hol  liefert den jeweils aktuellen Kontext
 */
export function einheitDialog(e, hol) {
  if (hol().darfPlanen) bearbeiten(e, hol); else ansehen(e, hol);
}
