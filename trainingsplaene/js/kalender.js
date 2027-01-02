// kalender.js — die Startseite: Plan und Aktivitäten im Monat oder in der Woche.
//
// Eine Einheit trägt ihre Aktivität in sich (Soll und Ist in einem Kasten);
// was zu keiner Einheit gehört, steht darunter für sich. Rechts die Woche in
// Summe. Der Trainer legt mit „+“ an, klickt zum Bearbeiten und zieht zum
// Verschieben; der Athlet sieht dieselbe Ansicht ohne diese Handgriffe.

import { h, s } from '../../training/js/charts.js';
import * as F from '../../training/js/format.js';
import * as M from '../../training/js/model.js';
import { catColor, segmented } from '../../training/js/ui.js';
import { bilanz, zustand, istNotiz, nachPlan } from './zuordnung.js';
import { sollText, sollTeile, istText, istTeile, abweichung, WOCHENTAGE, wochentag } from './teile.js';
import { satzText } from './uebungen.js';

let anker = null;                      // Tag, um den sich die Ansicht dreht; bleibt beim Seitenwechsel
let blaettere = () => {};              // in der zuletzt gezeichneten Ansicht: -1 zurück, 1 weiter

const schmal = () => window.matchMedia('(max-width: 760px)').matches;

const ZUSTAND = { gut: 'erledigt', mittel: 'erledigt, mit Abweichung', weit: 'erledigt, mit großer Abweichung', verpasst: 'nicht gemacht' };

/** Kalenderwoche nach ISO 8601 (die Woche mit dem Donnerstag). */
export function kalenderwoche(montag) {
  const do_ = M.addDays(montag, 3);
  const erster = M.startOfWeek(new Date(do_.getFullYear(), 0, 4));
  return 1 + Math.round(M.dayDiff(erster, montag) / 7);
}

/* ------------------------------------------------------------------ */
/* Kästen                                                              */
/* ------------------------------------------------------------------ */

/** Zwei Blätter; beim Einfügen das vordere mit „+“. */
const symbol = (einfuegen = false) => s('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' },
  s('path', { d: 'M10.5 5V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h2' }),
  s('rect', { x: 5.5, y: 5.5, width: 9, height: 9, rx: 1.5 }), einfuegen ? s('path', { d: 'M10 7.8v4.4M7.8 10h4.4' }) : null);

const kopieKnopf = (titel, ctx, einheit) => (ctx.darfPlanen ? h('button', {
  type: 'button', class: 'eh-kopie', title: 'Kopieren', 'aria-label': `„${titel}“ kopieren`, onclick: () => ctx.merke(einheit()),
}, symbol()) : null);

const werte = (klasse, teile) => h('span', { class: klasse }, teile.map((t) => h('span', { text: t })));

function einheitKarte(e, ctx, { ausfuehrlich = false } = {}) {
  const akts = ctx.zuordnung.zuEinheit.get(e.id) || [];
  const erl = ctx.erledigt.get(e.id);
  const z = zustand(e, akts, ctx.heute, erl);
  // Nur abgehakt heißt „wie geplant“, dann steht alles schon in der Zeile darüber.
  const b = akts.length || erl?.min != null || erl?.km != null ? bilanz(e, akts, erl) : null;
  const soll = sollText(e);
  // An einem anderen Tag gemacht: dazusagen, dort steht die Aktivität ja nicht.
  const anderswo = akts.length && !akts.some((a) => a.day === e.tag) ? `am\u00a0${wochentag(akts[0].day)}` : null;
  const uebungen = ausfuehrlich ? erl?.uebungen || e.uebungen : null;
  const oeffne = () => ctx.oeffne(e);
  // Kein <button>: darin steckt das Häkchen, und Firefox zieht keine Knöpfe.
  return h('div', {
    class: `eh ${z}`, style: { borderLeftColor: catColor(e.sport) }, dataset: { einheit: e.id }, draggable: ctx.darfPlanen ? 'true' : null,
  },
  h('div', {
    class: 'eh-knopf', role: 'button', tabindex: '0',
    'aria-label': [e.titel, soll && `geplant ${soll}`, ZUSTAND[z], b && `Ist ${istText(b)}`].filter(Boolean).join(', '),
    onclick: oeffne, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); oeffne(); } },
  },
  h('span', { class: 'eh-titel', text: e.titel }),
  soll ? werte('eh-soll', sollTeile(e)) : null,
  b ? werte('eh-ist', ['Ist', ...istTeile(b), anderswo, abweichung(b)].filter(Boolean)) : null,
  e.text && (ausfuehrlich || istNotiz(e)) ? h('span', { class: 'eh-text', text: e.text }) : null,
  uebungen?.length ? h('span', { class: 'eh-text', text: uebungen.map((u) => [u.name, satzText(u)].filter(Boolean).join(' ')).join('\n') }) : null),
  kopieKnopf(e.titel, ctx, () => e),
  haken(e, ctx, { z, akts, erl }));
}

/** Mit Aktivität ein festes ✓, sonst ein Kästchen zum Abhaken; bei Künftigem erst im Fenster der Einheit. */
function haken(e, ctx, { z, akts, erl }) {
  if (z === 'notiz') return null;
  if (akts.length) return h('span', { class: 'eh-zeichen', text: '✓', title: ZUSTAND[z] });
  if (!erl && e.tag > ctx.heute) return null;
  return h('button', {
    type: 'button', class: 'eh-haken', text: erl ? '✓' : '', 'aria-pressed': String(!!erl), 'aria-label': `„${e.titel}“ erledigt`,
    title: erl ? 'Von Hand abgehakt. Klicken nimmt das Häkchen weg.' : 'Abhaken', onclick: () => ctx.hake(e),
  });
}

/** Eine Aktivität als Vorlage für eine Einheit: gleich lang, gleich weit. */
const alsEinheit = (a) => ({
  sport: a.cat, titel: a.name, min: Math.round((a.moving || a.elapsed || 0) / 60) || null,
  km: a.cat !== 'strength' && a.dist ? Math.round(a.dist / 100) / 10 || null : null, int: null, text: null,
});

function aktKarte(a, ctx) {
  return h('div', { class: 'ak-rahmen' }, h('a', { class: 'ak', href: `#/a/${encodeURIComponent(a.id)}`, style: { borderLeftColor: catColor(a.cat) }, title: 'Nicht geplant' },
    h('span', { class: 'eh-titel', text: a.name }),
    werte('eh-soll', istTeile({ sek: a.moving || a.elapsed || 0, dist: a.cat === 'strength' ? 0 : a.dist || 0 }))),
  kopieKnopf(a.name, ctx, () => alsEinheit(a)));
}

/* ------------------------------------------------------------------ */
/* Wochensumme                                                         */
/* ------------------------------------------------------------------ */

function summe(montag, ctx, nachTag) {
  const je = new Map(M.CATS.map((c) => [c, { soll: 0, ist: 0, sollKm: 0, istKm: 0 }]));
  let tss = 0;
  const einheiten = [];
  for (let i = 0; i < 7; i += 1) {
    const t = nachTag.get(M.dayKey(M.addDays(montag, i)));
    if (!t) continue;
    for (const e of t.plan) {
      einheiten.push(e);
      if (istNotiz(e)) continue;
      je.get(e.sport).soll += e.min || 0;
      je.get(e.sport).sollKm += e.km || 0;
      // Von Hand abgehakt; mit Aktivität zählt unten die Aufzeichnung.
      const erl = ctx.erledigt.get(e.id);
      if (erl && !ctx.zuordnung.zuEinheit.has(e.id)) {
        const b = bilanz(e, [], erl);
        je.get(e.sport).ist += b.sek / 60;
        je.get(e.sport).istKm += b.dist / 1000;
      }
    }
    for (const a of t.akts) {
      je.get(a.cat).ist += (a.moving || a.elapsed || 0) / 60;
      if (a.cat !== 'strength') je.get(a.cat).istKm += (a.dist || 0) / 1000;
      tss += a.tss || 0;
    }
  }
  const zeilen = [...je].filter(([, v]) => v.soll || v.ist || v.sollKm);
  const soll = zeilen.reduce((s, [, v]) => s + v.soll, 0);
  const ist = zeilen.reduce((s, [, v]) => s + v.ist, 0);
  const std = (min) => `${Math.floor(Math.round(min) / 60)}:${String(Math.round(min) % 60).padStart(2, '0')}`;
  const km = (v) => F.num(v, v && v < 10 ? 1 : 0);

  const knoepfe = ctx.darfPlanen ? h('span', { class: 'sm-knoepfe' },
    einheiten.length ? h('button', { type: 'button', class: 'mini-btn small', text: 'Kopieren', title: 'Alle Einheiten dieser Woche merken',
      onclick: () => ctx.kopiere(montag, einheiten) }) : null,
    ctx.ablage ? h('button', { type: 'button', class: 'mini-btn small', text: 'Einfügen', title: `${ctx.ablage.length} gemerkte Einheiten in diese Woche einfügen`,
      onclick: () => ctx.fuegeEin(montag) }) : null) : null;

  return h('aside', { class: 'kal-summe', 'aria-label': `Kalenderwoche ${kalenderwoche(montag)}` },
    h('div', { class: 'sm-kopf' }, h('span', { text: `KW ${kalenderwoche(montag)}` }), knoepfe),
    zeilen.length ? h('div', { class: 'sm-gross' }, `${std(ist)} `, h('span', { class: 'muted', text: soll ? `von ${std(soll)} h` : 'h' })) : null,
    soll ? h('div', { class: 'sm-leiste', title: `${Math.round((ist / soll) * 100)} % der geplanten Zeit` },
      h('span', { style: { width: `${Math.min(100, (ist / soll) * 100)}%` } })) : null,
    zeilen.length > 1 || (zeilen[0] && (zeilen[0][1].sollKm || zeilen[0][1].istKm))
      ? h('div', { class: 'sm-sport' }, zeilen.map(([c, v]) => h('div', { title: `${M.CAT_LABEL[c]}: Ist / geplant` },
        h('span', { class: 'sport-dot', style: { background: catColor(c) } }),
        h('span', { text: v.sollKm || v.istKm ? `${km(v.istKm)}${v.sollKm ? ` / ${km(v.sollKm)}` : ''} km` : `${std(v.ist)}${v.soll ? ` / ${std(v.soll)}` : ''} h` })))) : null,
    tss ? h('div', { class: 'sm-tss', text: `${Math.round(tss)} TSS` }) : null);
}

/* ------------------------------------------------------------------ */
/* Seite                                                               */
/* ------------------------------------------------------------------ */

function tagZelle(d, ctx, nachTag, { monat, ausfuehrlich }) {
  const key = M.dayKey(d);
  const t = nachTag.get(key) || { plan: [], frei: [] };
  const klassen = ['kal-tag'];
  if (key === ctx.heute) klassen.push('heute');
  if (monat != null && d.getMonth() !== monat) klassen.push('aussen');
  if (!t.plan.length && !t.frei.length) klassen.push('leer');
  const einfuegen = ctx.darfPlanen && ctx.gemerkt ? h('button', {
    type: 'button', class: 'kal-plus einfuegen', title: `„${ctx.gemerkt.titel}“ hier einfügen`, 'aria-label': `„${ctx.gemerkt.titel}“ am ${F.dateLong(key)} einfügen`,
    onclick: () => ctx.fuegeEinheitEin(key),
  }, symbol(true)) : null;
  const plus = ctx.darfPlanen && !einfuegen ? h('button', {
    type: 'button', class: 'kal-plus', text: '+', title: 'Einheit eintragen', 'aria-label': `Einheit am ${F.dateLong(key)} eintragen`,
    onclick: () => ctx.neu(key),
  }) : null;
  const zelle = h('div', { class: klassen.join(' '), dataset: { tag: key } },
    h('div', { class: 'kal-tagkopf' },
      h('span', { class: 'kal-wt', text: WOCHENTAGE[(d.getDay() + 6) % 7] }),
      h('span', { class: 'kal-num' }, `${d.getDate()}.`, d.getDate() === 1 ? h('span', { class: 'kal-mon', text: ` ${F.MON[d.getMonth()]}` }) : null), einfuegen || plus),
    h('div', { class: 'kal-inhalt' },
      t.plan.map((e) => einheitKarte(e, ctx, { ausfuehrlich })), t.frei.map((a) => aktKarte(a, ctx))));
  if (ctx.darfPlanen) ziehziel(zelle, key, ctx);
  return zelle;
}

const ZIEHEN = 'text/x-einheit';
function ziehziel(zelle, key, ctx) {
  const kopie = (ev) => ev.ctrlKey || ev.altKey || ev.metaKey;
  zelle.addEventListener('dragstart', (ev) => {
    const k = ev.target.closest('.eh');
    if (!k) return;
    ev.dataTransfer.setData(ZIEHEN, k.dataset.einheit);
    ev.dataTransfer.effectAllowed = 'copyMove';
    k.classList.add('zieht');
  });
  zelle.addEventListener('dragend', (ev) => ev.target.classList?.remove('zieht'));
  zelle.addEventListener('dragover', (ev) => {
    if (!ev.dataTransfer.types.includes(ZIEHEN)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = kopie(ev) ? 'copy' : 'move';
    zelle.classList.add('ziel');
  });
  zelle.addEventListener('dragleave', (ev) => { if (!zelle.contains(ev.relatedTarget)) zelle.classList.remove('ziel'); });
  zelle.addEventListener('drop', (ev) => {
    zelle.classList.remove('ziel');
    const id = ev.dataTransfer.getData(ZIEHEN);
    if (!id) return;
    ev.preventDefault();
    ctx.verschiebe(id, key, kopie(ev));
  });
}

/**
 * ctx: { model, einheiten, zuordnung, erledigt, heute, darfPlanen, prefs, ablage,
 *        oeffne(einheit), hake(einheit), neu(tag), verschiebe(id, tag, kopie), kopiere(montag, einheiten),
 *        fuegeEin(montag), gemerkt, merke(einheit | null), fuegeEinheitEin(tag), hochladen(), zeichne() }
 */
export function renderKalender(root, ctx) {
  const heute = F.localDate(ctx.heute);
  if (!anker) anker = heute;
  const ansicht = ctx.prefs.get('ansicht', schmal() ? 'woche' : 'monat');
  const istMonat = ansicht === 'monat';

  const nachTag = new Map();
  const tag = (k) => { if (!nachTag.has(k)) nachTag.set(k, { plan: [], akts: [], frei: [] }); return nachTag.get(k); };
  for (const e of [...ctx.einheiten].sort(nachPlan)) tag(e.tag).plan.push(e);
  for (const a of ctx.model.acts) {
    tag(a.day).akts.push(a);
    if (!ctx.zuordnung.zuAkt.has(a.id)) tag(a.day).frei.push(a);
  }

  const erster = istMonat ? new Date(anker.getFullYear(), anker.getMonth(), 1) : anker;
  const letzter = istMonat ? new Date(anker.getFullYear(), anker.getMonth() + 1, 0) : anker;
  const wochen = [];
  for (let m = M.startOfWeek(erster); m <= letzter; m = M.addDays(m, 7)) wochen.push(m);

  const gehe = (d) => { anker = d; ctx.zeichne(); };
  const blaettern = (n) => gehe(istMonat ? new Date(anker.getFullYear(), anker.getMonth() + n, 1) : M.addDays(anker, 7 * n));
  blaettere = blaettern;
  const ende = M.addDays(wochen[0], 6);
  const titel = istMonat ? `${F.MONL[anker.getMonth()]} ${anker.getFullYear()}`
    : `${wochen[0].getDate()}.${wochen[0].getMonth() === ende.getMonth() ? '' : ` ${F.MON[wochen[0].getMonth()]}`} – ${ende.getDate()}. ${F.MON[ende.getMonth()]} ${ende.getFullYear()}`;

  root.append(h('div', { class: 'kal-leiste' },
    h('div', { class: 'kal-blaettern' },
      h('button', { type: 'button', class: 'icon-btn', text: '‹', title: 'Pfeiltaste links', 'aria-label': istMonat ? 'Voriger Monat' : 'Vorige Woche', onclick: () => blaettern(-1) }),
      h('button', { type: 'button', class: 'icon-btn', text: 'Heute', onclick: () => gehe(heute) }),
      h('button', { type: 'button', class: 'icon-btn', text: '›', title: 'Pfeiltaste rechts', 'aria-label': istMonat ? 'Nächster Monat' : 'Nächste Woche', onclick: () => blaettern(1) })),
    h('h1', { class: 'kal-titel', text: titel, 'aria-live': 'polite' }),
    h('div', { class: 'kal-rechts' },
      segmented([['monat', 'Monat'], ['woche', 'Woche']], ansicht, (v) => {
        ctx.prefs.set('ansicht', v);
        // Aus dem laufenden Monat kommend zur heutigen Woche, sonst zur ersten des Monats.
        if (v === 'woche' && anker.getFullYear() === heute.getFullYear() && anker.getMonth() === heute.getMonth()) anker = heute;
        ctx.zeichne();
      }, 'Ansicht'),
      h('button', { type: 'button', class: 'btn hochladen', text: 'Aktivität hochladen', onclick: () => ctx.hochladen() }))));

  if (ctx.darfPlanen && ctx.gemerkt) {
    root.append(h('div', { class: 'kal-gemerkt', role: 'status' },
      h('span', { class: 'sport-dot', style: { background: catColor(ctx.gemerkt.sport) } }),
      h('span', {}, h('b', { text: ctx.gemerkt.titel }), ' kopiert. Mit ', h('span', { class: 'kal-symbol' }, symbol(true)), ' beim gewünschten Tag einfügen, auch mehrmals.'),
      h('button', { type: 'button', class: 'mini-btn', text: 'Fertig', onclick: () => ctx.merke(null) })));
  }
  root.append(h('div', { class: `kal ${ansicht}` },
    h('div', { class: 'kal-kopf', 'aria-hidden': 'true' }, WOCHENTAGE.map((w) => h('div', { text: w })), h('div', { text: 'Woche' })),
    wochen.map((m) => h('section', { class: 'kal-woche' },
      Array.from({ length: 7 }, (_, i) => tagZelle(M.addDays(m, i), ctx, nachTag, { monat: istMonat ? anker.getMonth() : null, ausfuehrlich: !istMonat })),
      summe(m, ctx, nachTag)))));

  root.append(h('div', { class: 'kal-legende' },
    [['gut', 'wie geplant'], ['mittel', 'mit Abweichung'], ['verpasst', 'nicht gemacht'], ['frei', 'nicht geplant']]
      .map(([k, text]) => h('span', {}, h('i', { class: `muster ${k}` }), text)),
    h('span', { class: 'kal-tipp', text: `${ctx.darfPlanen ? 'Ziehen verschiebt eine Einheit, mit Strg wird kopiert. ' : ''}Mit ← und → blättern.` })));
}

/** ← und → blättern wie die Knöpfe ‹ und ›, solange der Kalender zu sehen ist. */
export function pfeiltaste(ev) {
  const n = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
  // Alt+← ist „Zurück“ im Browser, und in einem Textfeld bewegen die Pfeile den Cursor.
  if (!n || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.target.closest?.('input, textarea')) return;
  if (!document.querySelector('.kal') || document.querySelector('dialog[open]')) return;
  ev.preventDefault();                 // sonst wechselte nach der Auswahl oben rechts der Athlet
  blaettere(n);
}
