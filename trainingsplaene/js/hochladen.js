// hochladen.js — Aktivitäten von der Festplatte in den Kalender.

import { h } from '../../training/js/charts.js';
import { catColor } from '../../training/js/ui.js';
import { aktivitaeten } from './dateien.js';
import { dialog, tagKurz, istText, fehlertext } from './teile.js';

const JE_PAKET = 10;
const MAX_ZEILEN = 15;

const ende = (a) => a.ts + (a.elapsed || a.moving || 0);

/** Schon vorhanden: gleicher Start oder mehr als zur Hälfte zur selben Zeit. */
export function doppelt(a, vorhandene) {
  return vorhandene.find((b) => {
    if (a.ts === b.ts) return true;
    const gemeinsam = Math.min(ende(a), ende(b)) - Math.max(a.ts, b.ts);
    return gemeinsam > 0.5 * Math.min(ende(a) - a.ts, ende(b) - b.ts) && gemeinsam > 0;
  }) || null;
}

function freieKennung(id, belegt) {
  let k = id;
  for (let n = 2; belegt.has(k); n += 1) k = `${id}-${n}`;
  return k;
}

const HILFE = [
  ['Garmin', 'connect.garmin.com im Browser: Aktivität öffnen → Zahnrad → „Original exportieren“. Das ZIP kannst du so hochladen, wie es ist.'],
  ['Strava', 'strava.com im Browser: Aktivität öffnen → ⋯ → „Original exportieren“ oder „GPX exportieren“.'],
  ['Andere', 'Wahoo, Polar, Suunto, COROS und die meisten Apps können eine Aktivität als FIT, TCX oder GPX ausgeben. FIT enthält am meisten.'],
];

/**
 * @param {() => object} hol  aktueller Kontext { bestand, zuordnung, fuer }
 * @param {FileList|File[]} [dateien]  schon ausgewählte (hereingezogene) Dateien
 */
export function hochladenDialog(hol, dateien) {
  let abbruch = false;
  let laeuft = false;
  // Am Handy ohne Filter: dort sind .fit und .tcx oft unbekannt und wären dann
  // nicht auswählbar. Erkannt wird ohnehin am Inhalt.
  const filter = window.matchMedia('(pointer: coarse)').matches ? null : '.fit,.tcx,.gpx,.zip,.gz';
  const wahl = h('input', { type: 'file', multiple: true, accept: filter, class: 'tp-datei', id: 'tp-datei' });
  const flaeche = h('label', { class: 'tp-ablage', for: 'tp-datei' },
    h('b', { text: 'Dateien auswählen' }), h('span', { class: 'muted', text: 'oder hierher ziehen — FIT, TCX, GPX oder ZIP, auch mehrere' }));
  const stand = h('p', { class: 'tp-stand', role: 'status' });
  const liste = h('div', { class: 'tp-ergebnis' });
  const zu = h('button', { type: 'button', class: 'btn', text: 'Schließen', onclick: () => el.close() });
  const el = dialog(hol().fuer ? `Aktivität hochladen für ${hol().fuer}` : 'Aktivität hochladen', h('div', {},
    wahl, flaeche, stand, liste,
    h('details', { class: 'more' }, h('summary', { text: 'Wie komme ich an die Datei?' }),
      h('dl', { class: 'tp-hilfe' }, HILFE.map(([a, b]) => [h('dt', { text: a }), h('dd', { text: b })]))),
    h('div', { class: 'dlg-foot' }, h('span', { class: 'spacer' }), zu)),
  { klasse: 'tp-hochladen', beimSchliessen: () => { abbruch = true; } });

  wahl.addEventListener('change', () => { const d = [...wahl.files]; wahl.value = ''; nimm(d); });
  for (const art of ['dragover', 'dragleave', 'drop']) {
    el.addEventListener(art, (ev) => {
      if (!ev.dataTransfer?.types.includes('Files')) return;
      ev.preventDefault();
      ev.stopPropagation();
      flaeche.classList.toggle('ziel', art === 'dragover');
      if (art === 'drop') nimm([...ev.dataTransfer.files]);
    });
  }

  async function nimm(files) {
    if (laeuft || !files.length) return;
    laeuft = true;
    flaeche.classList.add('beschaeftigt');
    wahl.disabled = true;
    liste.replaceChildren();
    const { bestand } = hol();
    const vorhanden = [...bestand.werte.akt].map(([id, a]) => ({ ...a, id }));
    const belegt = new Set(vorhanden.map((a) => a.id));
    const neu = [];
    const ausgelassen = [];
    let gelesen = 0;
    let paket = [];
    let problem = null;
    const sichere = async () => {
      if (!paket.length) return;
      const p = paket;
      paket = [];
      await bestand.speichern(p.flatMap(({ summ, detail }) => [['akt', summ.id, summ], ['detail', summ.id, detail]]));
      neu.push(...p.map((x) => x.summ));
    };
    try {
      for await (const r of aktivitaeten(files)) {
        if (abbruch) break;
        if (r.fehler) { ausgelassen.push([r.datei, r.fehler]); continue; }
        for (const a of r.akt) {
          gelesen += 1;
          const schon = doppelt(a.summ, vorhanden);
          if (schon) {
            ausgelassen.push([`${a.summ.name}, ${tagKurz(a.summ.start.slice(0, 10))}`, schon.ts === a.summ.ts ? 'ist schon da' : `überschneidet sich mit „${schon.name}“`]);
            continue;
          }
          a.summ.id = freieKennung(a.summ.id, belegt);
          a.detail.id = a.summ.id;
          belegt.add(a.summ.id);
          vorhanden.push(a.summ);
          paket.push(a);
        }
        stand.textContent = `${gelesen} gelesen …`;
        if (paket.length >= JE_PAKET) await sichere();
      }
      if (!abbruch) await sichere();
    } catch (e) { problem = e; }
    laeuft = false;
    flaeche.classList.remove('beschaeftigt');
    wahl.disabled = false;
    bericht(neu, ausgelassen, problem);
  }

  function bericht(neu, ausgelassen, problem) {
    const { zuordnung } = hol();
    const verknuepft = neu.filter((a) => zuordnung.zuAkt.has(a.id)).length;
    stand.textContent = problem ? `Abgebrochen: ${fehlertext(problem)}`
      : neu.length === 0 ? 'Nichts Neues dabei.'
        : `${neu.length === 1 ? 'Eine Aktivität' : `${neu.length} Aktivitäten`} übernommen${verknuepft ? `, ${verknuepft === neu.length ? (neu.length === 1 ? 'mit dem Plan' : 'alle mit dem Plan') : `${verknuepft} mit dem Plan`} verknüpft` : ''}.`;
    stand.classList.toggle('fehler', !!problem);
    const zeilen = [
      ...neu.map((a) => {
        const v = zuordnung.zuAkt.get(a.id);
        return h('a', { class: 'tp-zeile', href: `#/a/${encodeURIComponent(a.id)}`, onclick: () => el.close() },
          h('span', { class: 'sport-dot', style: { background: catColor(a.cat) } }),
          h('span', {}, h('b', { text: a.name }), ` ${tagKurz(a.start.slice(0, 10))} · ${istText({ sek: a.moving || a.elapsed || 0, dist: a.dist || 0 })}`),
          h('span', { class: 'muted', text: v ? `→ ${v.einheit.titel}` : 'nicht geplant' }));
      }),
      ...ausgelassen.map(([was, warum]) => h('div', { class: 'tp-zeile aus' }, h('span', { text: '–' }), h('span', { text: was }), h('span', { class: 'muted', text: warum }))),
    ];
    liste.replaceChildren(...zeilen.slice(0, MAX_ZEILEN),
      ...(zeilen.length > MAX_ZEILEN ? [h('p', { class: 'muted', text: `… und ${zeilen.length - MAX_ZEILEN} weitere` })] : []));
  }

  if (dateien?.length) nimm([...dateien]);
}

/** Dateien irgendwo auf die Seite ziehen öffnet den Dialog gleich damit. */
export function ueberallAblegen(darf, oeffne) {
  let tiefe = 0;
  const hatDateien = (ev) => ev.dataTransfer?.types.includes('Files') && darf();
  document.addEventListener('dragenter', (ev) => { if (hatDateien(ev)) { tiefe += 1; document.body.classList.add('tp-ziehen'); } });
  document.addEventListener('dragleave', (ev) => {
    if (!hatDateien(ev)) return;
    tiefe -= 1;
    if (tiefe <= 0) { tiefe = 0; document.body.classList.remove('tp-ziehen'); }
  });
  document.addEventListener('dragover', (ev) => { if (hatDateien(ev)) ev.preventDefault(); });
  document.addEventListener('drop', (ev) => {
    tiefe = 0;
    document.body.classList.remove('tp-ziehen');
    if (!hatDateien(ev)) return;
    ev.preventDefault();
    oeffne([...ev.dataTransfer.files]);
  });
}
