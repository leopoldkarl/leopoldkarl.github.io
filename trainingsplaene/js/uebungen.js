// uebungen.js — Kraftübungen: lesen, anzeigen, eingeben.
//
// Dieselbe Form im Plan und im Protokoll (was wirklich gemacht wurde):
//   [{ name: 'Kniebeuge', zeit: false, saetze: [{ wdh: 10, kg: 60 }, …] }]
// Mit `zeit` zählt `wdh` Sekunden statt Wiederholungen (Plank). Ohne Gewicht
// ist `kg` null. Beides darf fehlen, auch die Sätze insgesamt.

import { h } from '../../training/js/charts.js';
import * as F from '../../training/js/format.js';
import { Hinweis } from './api.js';

const NB = '\u00a0';
const MAX_UEBUNGEN = 40;
const MAX_SAETZE = 20;

const BEKANNT = [
  'Kniebeuge', 'Frontkniebeuge', 'Kreuzheben', 'Rumänisches Kreuzheben', 'Bankdrücken', 'Schrägbankdrücken', 'Schulterdrücken',
  'Klimmzug', 'Latzug', 'Langhantelrudern', 'Kabelrudern', 'Liegestütz', 'Dips', 'Ausfallschritt', 'Bulgarische Kniebeuge', 'Beinpresse',
  'Beinbeuger', 'Beinstrecker', 'Hip Thrust', 'Wadenheben', 'Bizepscurl', 'Trizepsdrücken', 'Seitheben', 'Face Pull', 'Plank', 'Seitstütz',
  'Crunch', 'Beinheben', 'Russian Twist', 'Superman', 'Kettlebell Swing',
];

const kgText = (kg) => `${F.num(kg, Number.isInteger(kg) ? 0 : Number.isInteger(kg * 10) ? 1 : 2)}${NB}kg`;

/** „3 × 10 mit 60 kg“; verschiedene Sätze durch Komma getrennt: „1 × 10 mit 60 kg, 2 × 8 mit 65 kg“ */
export function satzText({ zeit, saetze }) {
  const gruppen = [];
  for (const s of saetze || []) {
    const g = gruppen.at(-1);
    if (g && g.wdh === s.wdh && g.kg === s.kg) g.n += 1; else gruppen.push({ ...s, n: 1 });
  }
  return gruppen.map(({ n, wdh, kg }) => {
    const menge = wdh == null ? '' : `${wdh}${zeit ? `${NB}s` : ''}`;
    return `${n}${NB}×${NB}${[menge, kg == null ? '' : kgText(kg)].filter(Boolean).join(' mit ')}`;
  }).join(', ');
}

/** Alle schon verwendeten Namen und die üblichen, für die Vorschläge beim Tippen. */
export const uebungsnamen = (listen) => [...new Set([...listen.flatMap((l) => (l || []).map((u) => u.name)), ...BEKANNT])].sort((a, b) => a.localeCompare(b, 'de'));

const schluessel = (name) => name.trim().toLowerCase();

/** Geplante und gemachte Übungen nebeneinander; eines von beiden darf fehlen. */
export function uebungenTabelle(plan, ist) {
  const offen = [...(ist || [])];
  const zeilen = (plan || []).map((p) => {
    const i = offen.findIndex((u) => schluessel(u.name) === schluessel(p.name));
    return [p.name, p, i < 0 ? null : offen.splice(i, 1)[0]];
  }).concat(offen.map((u) => [u.name, null, u]));
  if (!zeilen.length) return null;
  const spalten = [plan?.length && 'geplant', ist?.length && 'gemacht'].filter(Boolean);
  const text = (u) => (u ? satzText(u) || '✓' : '–');
  return h('table', { class: 'tp-uebungen' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Übung' }), spalten.map((s) => h('th', { scope: 'col', text: s })))),
    h('tbody', {}, zeilen.map(([name, p, i]) => h('tr', {}, h('th', { scope: 'row', text: name }),
      plan?.length ? h('td', { text: p && !satzText(p) ? '' : text(p) }) : null, ist?.length ? h('td', { text: text(i) }) : null))));
}

/* ------------------------------------------------------------------ */
/* Eingabe                                                             */
/* ------------------------------------------------------------------ */

const zahl = (kg) => (kg == null ? '' : String(kg).replace('.', ','));

function leseSatz(wdh, kg, wo) {
  const w = wdh.trim();
  const g = kg.trim().replace(',', '.');
  if (!w && !g) return null;
  if (w && !/^[1-9]\d{0,3}$/.test(w)) throw new Hinweis(`${wo}: „${w}“ ist keine ganze Zahl.`);
  if (g && !/^\d{1,3}(\.\d{1,2})?$/.test(g)) throw new Hinweis(`${wo}: Das Gewicht „${kg.trim()}“ ist nicht lesbar.`);
  return { wdh: w ? +w : null, kg: g && +g > 0 ? +g : null };
}

/**
 * @param {object[]} start   schon vorhandene Übungen
 * @param {string[]} namen   Vorschläge
 * @returns {{ el: HTMLElement, lies: () => object[] }}  `lies` wirft bei Unlesbarem
 */
export function uebungenEingabe(start, namen) {
  const listeId = `tp-namen-${Math.random().toString(36).slice(2)}`;
  const bloecke = [];
  const host = h('div', { class: 'ue-liste' });

  function block(u) {
    const name = h('input', { class: 'input', type: 'text', list: listeId, maxlength: 80, autocomplete: 'off', placeholder: 'Übung', 'aria-label': 'Name der Übung', value: u.name || '' });
    const art = h('select', { class: 'input', 'aria-label': 'Wiederholungen oder Sekunden' }, h('option', { value: '', text: 'Wdh.' }), h('option', { value: 's', text: 'Sek.' }));
    art.value = u.zeit ? 's' : '';
    const saetze = [];
    const reihe = h('div', { class: 'ue-saetze' });
    const satz = (s) => {
      const nr = saetze.length + 1;
      const wdh = h('input', { class: 'input', type: 'text', inputmode: 'numeric', maxlength: 4, autocomplete: 'off', placeholder: art.value ? 'Sek.' : 'Wdh.', 'aria-label': `Satz ${nr}, ${art.value ? 'Sekunden' : 'Wiederholungen'}`, value: s?.wdh ?? '' });
      const kg = h('input', { class: 'input', type: 'text', inputmode: 'decimal', maxlength: 6, autocomplete: 'off', placeholder: '–', 'aria-label': `Satz ${nr}, Gewicht in kg`, value: zahl(s?.kg) });
      const el = h('span', { class: 'ue-satz' }, wdh, h('span', { class: 'muted', text: '×' }), kg, h('span', { class: 'muted', text: 'kg' }));
      saetze.push({ el, wdh, kg });
      knoepfe.before(el);
      weniger.hidden = saetze.length < 2;
      mehr.hidden = saetze.length >= MAX_SAETZE;
    };
    const weniger = h('button', { type: 'button', class: 'mini-btn', text: '−', title: 'Letzten Satz entfernen', 'aria-label': 'Letzten Satz entfernen', onclick: () => {
      saetze.pop().el.remove();
      weniger.hidden = saetze.length < 2;
      mehr.hidden = false;
    } });
    // Der nächste Satz ist meist wie der vorige.
    const mehr = h('button', { type: 'button', class: 'mini-btn ue-mehr', text: '+ Satz', onclick: () => {
      const letzter = saetze.at(-1);
      satz({ wdh: letzter.wdh.value, kg: letzter.kg.value });
      saetze.at(-1).wdh.select();
    } });
    const knoepfe = h('span', { class: 'ue-knoepfe' }, weniger, mehr);
    reihe.append(knoepfe);
    for (const s of u.saetze?.length ? u.saetze : [null]) satz(s);
    art.addEventListener('change', () => saetze.forEach((s, i) => {
      s.wdh.placeholder = art.value ? 'Sek.' : 'Wdh.';
      s.wdh.setAttribute('aria-label', `Satz ${i + 1}, ${art.value ? 'Sekunden' : 'Wiederholungen'}`);
    }));
    const b = {
      name,
      el: h('div', { class: 'ue', role: 'group', 'aria-label': 'Übung' },
        h('div', { class: 'ue-kopf' }, name, art, h('button', { type: 'button', class: 'mini-btn', text: '✕', title: 'Übung entfernen', 'aria-label': 'Übung entfernen', onclick: () => {
          bloecke.splice(bloecke.indexOf(b), 1);
          b.el.remove();
          neu.hidden = false;
        } })), reihe),
      lies() {
        const n = name.value.trim();
        const s = saetze.map((x, i) => leseSatz(x.wdh.value, x.kg.value, `${n || 'Übung'}, Satz ${i + 1}`)).filter(Boolean);
        if (!n && s.length) { name.focus(); throw new Hinweis('Bei einer Übung fehlt der Name.'); }
        return n ? { name: n, ...(art.value ? { zeit: true } : {}), saetze: s } : null;
      },
    };
    bloecke.push(b);
    host.append(b.el);
    neu.hidden = bloecke.length >= MAX_UEBUNGEN;
    return b;
  }

  const neu = h('button', { type: 'button', class: 'mini-btn', text: '+ Übung', onclick: () => block({}).name.focus() });
  for (const u of start || []) block(u);
  // Enter geht zum nächsten Feld, statt das halb ausgefüllte Formular abzuschicken.
  host.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
    ev.preventDefault();
    const felder = [...host.querySelectorAll('input, .ue-mehr:not([hidden])')];
    (felder[felder.indexOf(ev.target) + 1] || neu).focus();
  });
  return {
    el: h('div', { class: 'ue-eingabe' }, host, neu, h('datalist', { id: listeId }, namen.map((n) => h('option', { value: n })))),
    lies: () => bloecke.map((b) => b.lies()).filter(Boolean),
  };
}
