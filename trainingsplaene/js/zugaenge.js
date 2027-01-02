// zugaenge.js — Zugänge verwalten (nur Trainer).
//
// Passwörter gibt es hier nur im Moment des Anlegens: danach liegt auf dem
// Server nichts, woraus man sie lesen könnte. Vergisst jemand seines, setzt
// der Trainer ein neues.

import { h } from '../../training/js/charts.js';
import * as F from '../../training/js/format.js';
import { card, emptyNote, table } from '../../training/js/ui.js';
import * as S from './sitzung.js';
import { Hinweis } from './api.js';
import { passwortVorschlag } from './krypto.js';
import { dialog, frage, meldung, fehlertext } from './teile.js';

const MIN_LAENGE = 10;
// Ohne Umlaut: manche Nachrichten-Apps schneiden Links beim „ä“ ab. Die Seite
// dort leitet auf /trainingspläne weiter.
const ADRESSE = 'https://leopoldkarl.com/trainingsplaene';

const wann = (iso) => (iso ? F.dateShort(iso.slice(0, 10)) : 'noch nie');

/** Feld mit sichtbarem Passwort und Vorschlag — es muss ja weitergegeben werden. */
function passwortFeld(wert = passwortVorschlag()) {
  const el = h('input', { class: 'input', type: 'text', autocomplete: 'off', spellcheck: 'false', minlength: MIN_LAENGE, required: true, 'aria-label': 'Passwort', value: wert });
  return { el, zeile: h('div', { class: 'tp-pwfeld' }, el, h('button', { type: 'button', class: 'mini-btn', text: 'Anderes vorschlagen', onclick: () => { el.value = passwortVorschlag(); } })) };
}

/** Was der Athlet bekommt, zum Kopieren. */
function weitergeben(name, passwort, titel) {
  const text = `Dein Trainingsplan: ${ADRESSE}\nNutzername: ${name}\nPasswort: ${passwort}`;
  const el = dialog(titel, h('div', {},
    h('p', { class: 'note', text: 'Gib das weiter. Das Passwort wird nirgends gespeichert und lässt sich später nicht mehr anzeigen, nur neu setzen.' }),
    h('pre', { class: 'tp-weiter', text }),
    h('div', { class: 'dlg-foot' }, h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', text: 'Fertig', onclick: () => el.close() }),
      h('button', { type: 'button', class: 'btn primary', text: 'Kopieren', onclick: async (ev) => {
        try { await navigator.clipboard.writeText(text); ev.target.textContent = 'Kopiert ✓'; }
        catch { ev.target.textContent = 'Bitte von Hand markieren'; }
      } }))));
}

/** Formular, das während der Anfrage gesperrt ist und Fehler anzeigt. */
function formular(felder, knopf, absenden) {
  const fehler = h('p', { class: 'form-error', role: 'alert' });
  const btn = h('button', { type: 'submit', class: 'btn primary', text: knopf });
  const form = h('form', { class: 'tp-form' }, felder, fehler, btn);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    fehler.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Einen Moment …';
    try { await absenden(); } catch (e) { fehler.textContent = fehlertext(e); }
    btn.disabled = false;
    btn.textContent = knopf;
  });
  return form;
}

const feld = (name, el) => h('label', { class: 'fld' }, h('span', { text: name }), el);

function passwortDialog(ctx, a) {
  const pw = passwortFeld();
  const el = dialog(`Neues Passwort für ${a.anzeige}`, h('div', {},
    h('p', { class: 'note', text: 'Das bisherige Passwort gilt dann nicht mehr, und alle Geräte werden abgemeldet. Plan und Aktivitäten bleiben.' }),
    formular([feld('Passwort', pw.zeile)], 'Passwort setzen', async () => {
      await S.neuesPasswort(ctx.sitzung, a, pw.el.value);
      el.close();
      weitergeben(a.anzeige, pw.el.value, 'Neues Passwort gesetzt');
    })));
}

function eigenesDialog(ctx) {
  const pw = (ac) => h('input', { class: 'input', type: 'password', autocomplete: ac, required: true, minlength: ac === 'new-password' ? MIN_LAENGE : null });
  const alt = pw('current-password'); const neu = pw('new-password'); const neu2 = pw('new-password');
  const el = dialog('Eigenes Passwort ändern', h('div', {},
    h('p', { class: 'note', text: 'Andere Geräte werden abgemeldet.' }),
    formular([feld('Bisheriges Passwort', alt), feld('Neues Passwort', neu), feld('Neues Passwort wiederholen', neu2)], 'Ändern', async () => {
      if (neu.value !== neu2.value) throw new Hinweis('Die beiden neuen Passwörter sind nicht gleich.');
      await S.eigenesPasswort(ctx.sitzung, ctx.sitzung.ich.anzeige, alt.value, neu.value);
      el.close();
      meldung('Passwort geändert.');
    })));
}

/** ctx: { sitzung, athleten, kontingent, oeffneAthlet(id), neuLaden() } */
export function renderZugaenge(root, ctx) {
  const mb = (z) => `${F.num(z / 1e6, z < 1e7 ? 1 : 0)} MB`;
  const liste = ctx.athleten.length ? table(ctx.athleten, [
    { label: 'Nutzername', value: (a) => h('button', { type: 'button', class: 'tp-link', text: a.anzeige, title: 'Plan öffnen', onclick: () => ctx.oeffneAthlet(a.id) }) },
    { label: 'Angelegt', value: (a) => F.dateShort(a.angelegt.slice(0, 10)) },
    { label: 'Zuletzt hier', value: (a) => wann(a.zuletzt) },
    { label: 'Speicher', value: (a) => `${mb(a.belegt)} von ${mb(ctx.kontingent)}`, num: true },
    { label: '', value: (a) => h('span', { class: 'tp-knoepfe' },
      h('button', { type: 'button', class: 'mini-btn', text: 'Neues Passwort', onclick: () => passwortDialog(ctx, a) }),
      h('button', { type: 'button', class: 'mini-btn danger', text: 'Löschen', onclick: async () => {
        if (!await frage(`Zugang „${a.anzeige}“ löschen?`, 'Plan, Aktivitäten und Verknüpfungen werden mitgelöscht. Das lässt sich nicht rückgängig machen.', 'Endgültig löschen', { gefahr: true })) return;
        try { await S.zugangLoeschen(ctx.sitzung, a); meldung(`Zugang „${a.anzeige}“ gelöscht.`); } catch (e) { meldung(fehlertext(e), { fehler: true }); }
        ctx.neuLaden();
      } })) },
  ]) : emptyNote('Noch keine Zugänge. Lege unten den ersten an.');
  root.append(card('Zugänge', liste, {
    sub: 'Jeder sieht nur seinen eigenen Plan und seine eigenen Aktivitäten.',
    actions: h('button', { type: 'button', class: 'mini-btn', text: 'Eigenes Passwort ändern', onclick: () => eigenesDialog(ctx) }),
  }));

  const name = h('input', { class: 'input', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 32, required: true, placeholder: 'z. B. max' });
  const pw = passwortFeld();
  root.append(card('Neuer Zugang', formular([feld('Nutzername', name), feld('Passwort', pw.zeile)], 'Zugang anlegen', async () => {
    const n = name.value.trim();
    if (pw.el.value.length < MIN_LAENGE) throw new Hinweis(`Das Passwort braucht mindestens ${MIN_LAENGE} Zeichen.`);
    await S.zugangAnlegen(ctx.sitzung, n, pw.el.value);
    weitergeben(n, pw.el.value, `Zugang „${n}“ angelegt`);
    ctx.neuLaden();
  })));
}
