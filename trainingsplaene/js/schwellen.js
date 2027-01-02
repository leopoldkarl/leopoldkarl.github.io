// schwellen.js — Schwellenwerte eintragen. Sie ersetzen die Schätzungen aus
// model.js und gelten wie in der config.json von /training ab ihrem Datum.

import { h } from '../../training/js/charts.js';
import * as F from '../../training/js/format.js';
import { dayKey } from '../../training/js/model.js';
import { dialog, meldung, fehlertext } from './teile.js';

const zahl = (min, max) => (s) => { const v = Number(s.replace(',', '.')); return v >= min && v <= max ? v : undefined; };
/** „4:45“ je `m` Meter -> m/s */
const pace = (m) => (s) => { const x = /^(\d{1,2}):([0-5]\d)$/.exec(s); const sek = x ? +x[1] * 60 + +x[2] : 0; return sek >= 40 ? Number((m / sek).toFixed(4)) : undefined; };

// Schlüssel wie in model.js (thresholdResolver)
const FELDER = [
  ['ftp', 'FTP (Rad), Watt', zahl(50, 600), (v) => String(Math.round(v))],
  ['run_v', 'Schwellenpace (Laufen), min/km', pace(1000), (v) => F.pace(v, 1000, false)],
  ['swim_v', 'CSS (Schwimmen), min/100 m', pace(100), (v) => F.pace(v, 100, false)],
  ['lthr', 'Laktatschwellen-HF, bpm', zahl(80, 230), (v) => String(Math.round(v))],
  ['hr_max', 'Maximale HF, bpm', zahl(100, 240), (v) => String(Math.round(v))],
  ['hr_rest', 'Ruhe-HF, bpm', zahl(25, 110), (v) => String(Math.round(v))],
  ['weight', 'Gewicht, kg', zahl(25, 250), (v) => String(v).replace('.', ',')],
];

/** @param {() => object} hol  aktueller Kontext { bestand, model } */
export function schwellenDialog(hol) {
  const liste = () => [...(hol().bestand.werte.profil.get('main')?.schwellen || [])].sort((a, b) => (a.from < b.from ? 1 : -1));
  const heute = dayKey(new Date());
  // Der erste Eintrag soll auch für das Bisherige gelten, spätere ab heute.
  const erste = hol().model.acts[0]?.day;
  const ab = h('input', { class: 'input', type: 'date', required: true, value: liste().length || !erste ? heute : erste });
  const felder = FELDER.map(([k, name, lies, zeig]) => {
    const jetzt = hol().model.thAt(heute);
    const eingetragen = jetzt[k] != null && jetzt.src[k] !== 'geschätzt' ? zeig(jetzt[k]) : '';
    const el = h('input', { class: 'input', type: 'text', autocomplete: 'off', value: eingetragen,
      placeholder: jetzt[k] != null && !eingetragen ? `${zeig(jetzt[k])} (geschätzt)` : '' });
    return { k, name, lies, el, zeile: h('label', { class: 'fld' }, h('span', { text: name }), el) };
  });
  const fehler = h('p', { class: 'form-error', role: 'alert' });
  const verlauf = h('div');
  const sichern = (schwellen) => hol().bestand.speichern([['profil', 'main', { schwellen }]]);

  const zeichne = () => {
    const l = liste();
    verlauf.replaceChildren(...(l.length ? [h('h3', { text: 'Bisherige Einträge' }), ...l.map((s) => h('div', { class: 'tp-zeile' },
      h('span', {}, h('b', { text: `ab ${F.dateShort(s.from)}` }), ` ${FELDER.filter(([k]) => s[k] != null).map(([k, name, , zeig]) => `${name.split(/[ ,]/)[0]} ${zeig(s[k])}`).join(' · ')}`),
      h('button', { type: 'button', class: 'mini-btn small danger', text: 'Löschen', onclick: async () => {
        try { await sichern(liste().filter((x) => x.from !== s.from)); zeichne(); } catch (e) { meldung(fehlertext(e), { fehler: true }); }
      } })))] : []));
  };
  zeichne();

  const form = h('form', {},
    h('p', { class: 'note', text: 'Aus diesen Werten entstehen Belastung (TSS) und Zonen. Leere Felder bleiben geschätzt.' }),
    h('div', { class: 'tp-felder' }, h('label', { class: 'fld' }, h('span', { text: 'Gültig ab' }), ab), felder.map((f) => f.zeile)),
    fehler, h('div', { class: 'dlg-foot' }, h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', text: 'Schließen', onclick: () => el.close() }),
      h('button', { type: 'submit', class: 'btn primary', text: 'Speichern' })));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const neu = { from: ab.value };
    for (const f of felder) {
      const s = f.el.value.trim();
      if (!s) continue;
      const v = f.lies(s);
      if (v === undefined) { fehler.textContent = `„${s}“ ist kein brauchbarer Wert für ${f.name}.`; f.el.focus(); return; }
      neu[f.k] = v;
    }
    if (Object.keys(neu).length === 1) { fehler.textContent = 'Bitte mindestens einen Wert eintragen.'; return; }
    try {
      await sichern([...liste().filter((x) => x.from !== neu.from), neu]);
      el.close();
      meldung('Schwellenwerte gespeichert.');
    } catch (e) { fehler.textContent = fehlertext(e); }
  });
  const el = dialog('Schwellenwerte', h('div', {}, form, verlauf));
}
