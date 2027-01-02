// app.js — Start, Anmeldung, Seitenwechsel und alles, was den Plan ändert.
//
// Die Ansichten Übersicht, Aktivitäten, Fitness, Bestleistungen und die Seite
// einer Aktivität sind die von /training; hier kommen nur andere Daten hinein.

import { h, hideTip } from '../../training/js/charts.js';
import * as M from '../../training/js/model.js';
import { card, catColor } from '../../training/js/ui.js';
import * as R from '../../training/js/rekorde.js';
import { renderOverview } from '../../training/js/views/overview.js';
import { renderList } from '../../training/js/views/list.js';
import { renderFitness } from '../../training/js/views/fitness.js';
import { renderRecords } from '../../training/js/views/records.js';
import { renderActivity } from '../../training/js/views/activity.js';
import { useRekordeStore } from '../../training/js/views/rekorde-view.js';
import { SERVER } from './config.js';
import { anfrage, Hinweis } from './api.js';
import * as S from './sitzung.js';
import { neueKennung } from './krypto.js';
import { Bestand } from './bestand.js';
import { zuordnen } from './zuordnung.js';
import { renderKalender, pfeiltaste } from './kalender.js';
import { einheitDialog, geplantKarte, uebungenKarte } from './einheit.js';
import { uebungsnamen } from './uebungen.js';
import { hochladenDialog, ueberallAblegen } from './hochladen.js';
import { automatikDialog } from './automatik.js';
import { abholen, nieWieder } from './eingang.js';
import { schwellenDialog } from './schwellen.js';
import { renderZugaenge } from './zugaenge.js';
import { meldung, frage, fehlertext } from './teile.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const filterbar = $('filterbar');
const athletWahl = $('athlet');

/* ------------------------------------------------------------------ */
/* Einstellungen dieses Browsers                                       */
/* ------------------------------------------------------------------ */

const prefs = {
  get(k, sonst) {
    try { const v = localStorage.getItem(`trainingsplaene.${k}`); return v == null ? sonst : JSON.parse(v); } catch { return sonst; }
  },
  set(k, v) { try { localStorage.setItem(`trainingsplaene.${k}`, JSON.stringify(v)); } catch { /* egal */ } },
};

function darstellung(t) {
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  $('btn-theme').textContent = t === 'dark' ? '☾' : t === 'light' ? '☀' : '◐';
  $('btn-theme').title = `Darstellung: ${t === 'dark' ? 'dunkel' : t === 'light' ? 'hell' : 'wie System'}`;
}
darstellung(prefs.get('theme', 'auto'));
$('btn-theme').addEventListener('click', () => {
  const reihe = ['auto', 'light', 'dark'];
  const t = reihe[(reihe.indexOf(prefs.get('theme', 'auto')) + 1) % 3];
  prefs.set('theme', t);
  darstellung(t);
});

/* ------------------------------------------------------------------ */
/* Zustand                                                             */
/* ------------------------------------------------------------------ */

let sitzung = null;                    // { token, ich, schluessel }
let athleten = [];                     // nur beim Trainer gefüllt
let kontingent = 0;
let athlet = null;                     // wessen Plan gerade offen ist
let bestand = null;
const bestaende = new Map();           // schon geladene Athleten
let ablage = null;                     // kopierte Woche, auch über Athleten hinweg
let gemerkt = null;                    // kopierte Einheit, ebenso

// Aus dem Bestand abgeleitet, siehe rechne()
let model = null;
let einheiten = [];
let hand = new Map();
let zuordnung = null;

const istTrainer = () => sitzung?.ich.rolle === 'trainer';
const heute = () => M.dayKey(new Date());

function rechne() {
  const w = bestand.werte;
  model = M.buildModel({
    activities: [...w.akt].map(([id, a]) => ({ ...a, id, file: id })),
    athlete: { thresholds: w.profil.get('main')?.schwellen || [] },
  });
  einheiten = [...w.plan].map(([id, e]) => ({ ...e, id }));
  hand = new Map([...w.zu].map(([id, v]) => [id, v.e ?? null]));
  zuordnung = zuordnen(einheiten, model.acts, hand);
}

/** Speicher der Bestleistungen in der Form, die /training erwartet. */
function rekordeSpeicher(b) {
  const hoerer = new Set();
  const melde = (meta) => { for (const fn of hoerer) fn(st.state, meta); };
  const st = {
    state: R.normalizeState(b.werte.rekorde.get('main')),
    storageOk: true,
    subscribe(fn) { hoerer.add(fn); return () => hoerer.delete(fn); },
    commit(aendere, label = '') {
      aendere(st.state);
      melde({ label });
      sichere(() => b.speichern([['rekorde', 'main', structuredClone(st.state)]]));
    },
    nachladen() { st.state = R.normalizeState(b.werte.rekorde.get('main')); melde({ external: true }); },
  };
  return st;
}

/* ------------------------------------------------------------------ */
/* Plan ändern                                                         */
/* ------------------------------------------------------------------ */

/** Ausführen und Fehler anzeigen; true bei Erfolg. */
async function sichere(fn) {
  try { await fn(); return true; } catch (e) {
    if (e.status === 401) abgelaufen();
    else meldung(`Nicht gespeichert: ${fehlertext(e)}`, { fehler: true });
    return false;
  }
}

const letzterPlatz = (tag) => einheiten.filter((e) => e.tag === tag).reduce((m, e) => Math.max(m, e.pos ?? 0), 0) + 1;
const ohneId = ({ id, ...wert }) => wert;
const schreibe = (liste) => sichere(() => bestand.speichern(liste.map((e) => ['plan', e.id, ohneId(e)])));

async function mitRueckgaengig(tun, text, zurueck) {
  const b = bestand;
  if (await tun()) meldung(text, { knopf: 'Rückgängig', beiKlick: () => { if (b === bestand) zurueck(); } });
}

/** Aus dem Dialog; wirft bei Fehlern, damit dort nichts Getipptes verloren geht. */
async function speichereEinheit(alt, wert) {
  if (wert.sport !== 'note') prefs.set('sport', wert.sport);
  const pos = alt.id && alt.tag === wert.tag ? alt.pos : letzterPlatz(wert.tag);
  try { await bestand.speichern([['plan', alt.id || alt.kennung, { ...wert, pos }]]); } catch (e) {
    if (e.status === 401) abgelaufen();
    throw e;
  }
}

function loescheEinheit(e) {
  const erl = bestand.werte.erl.get(e.id);
  mitRueckgaengig(() => sichere(() => bestand.speichern([], [['plan', e.id], ...(erl ? [['erl', e.id]] : [])])), `„${e.titel}“ gelöscht.`,
    () => sichere(() => bestand.speichern([['plan', e.id, ohneId(e)], ...(erl ? [['erl', e.id, erl]] : [])])));
}

/** Von Hand abhaken, „wie geplant“; noch einmal nimmt das Häkchen weg. */
function hake(e) {
  const erl = bestand.werte.erl.get(e.id);
  if (!erl) return sichere(() => bestand.speichern([['erl', e.id, {}]]));
  return mitRueckgaengig(() => sichere(() => bestand.speichern([], [['erl', e.id]])), `Häkchen bei „${e.titel}“ entfernt.`,
    () => sichere(() => bestand.speichern([['erl', e.id, erl]])));
}

/** Was wirklich gemacht wurde, aus dem Dialog; wirft bei Fehlern wie speichereEinheit. */
async function protokolliere(id, wert) {
  try { await bestand.speichern([['erl', id, wert]]); } catch (e) {
    if (e.status === 401) abgelaufen();
    throw e;
  }
}

function verschiebeEinheit(id, tag, kopie) {
  const e = einheiten.find((x) => x.id === id);
  if (!e || (e.tag === tag && !kopie)) return;
  const neu = { ...e, id: kopie ? neueKennung() : e.id, tag, pos: letzterPlatz(tag) };
  mitRueckgaengig(() => schreibe([neu]), kopie ? `„${e.titel}“ kopiert.` : `„${e.titel}“ verschoben.`,
    () => (kopie ? sichere(() => bestand.speichern([], [['plan', neu.id]])) : schreibe([e])));
}

function kopiereWoche(montag, liste) {
  const ab = M.dayKey(montag);
  ablage = liste.map((e) => ({ ...ohneId(e), versatz: M.dayDiff(M.parseLocal(ab), M.parseLocal(e.tag)) }));
  meldung(`${liste.length === 1 ? 'Eine Einheit' : `${liste.length} Einheiten`} gemerkt — in einer anderen Woche „Einfügen“${athleten.length > 1 ? ', auch bei anderen Athleten' : ''}.`);
  zeichne();
}

function fuegeEin(montag) {
  const neu = ablage.map(({ versatz, ...e }) => {
    const tag = M.dayKey(M.addDays(montag, versatz));
    return { ...e, id: neueKennung(), tag, pos: letzterPlatz(tag) + (e.pos ?? 0) };
  });
  mitRueckgaengig(() => schreibe(neu), `${neu.length === 1 ? 'Eine Einheit' : `${neu.length} Einheiten`} eingefügt.`,
    () => sichere(() => bestand.speichern([], neu.map((e) => ['plan', e.id]))));
}

/** Eine Einheit kopieren; eingefügt wird sie an beliebig vielen Tagen, bis man fertig ist. */
function merke(e) {
  if (e) { const { id, tag, pos, ...wert } = e; gemerkt = wert; } else gemerkt = null;
  zeichne();
}

function fuegeEinheitEin(tag) {
  const neu = { ...gemerkt, id: neueKennung(), tag, pos: letzterPlatz(tag) };
  mitRueckgaengig(() => schreibe([neu]), `„${neu.titel}“ eingefügt.`, () => sichere(() => bestand.speichern([], [['plan', neu.id]])));
}

/** [[Aktivität, Einheit | null | undefined], …]; null = keine, undefined = wieder automatisch */
const verknuepfe = (paare) => sichere(() => bestand.speichern(
  paare.filter(([, e]) => e !== undefined).map(([a, e]) => ['zu', a, { e }]),
  paare.filter(([, e]) => e === undefined).map(([a]) => ['zu', a]),
));

async function loescheAktivitaet(a) {
  if (!await frage('Aktivität löschen?', `„${a.name}“ wird mit allen Verlaufsdaten gelöscht. Die Originaldatei auf deinem Gerät bleibt.`, 'Löschen', { gefahr: true })) return;
  if (await sichere(() => bestand.speichern(nieWieder(bestand, a), [['akt', a.id], ['detail', a.id], ['zu', a.id], ['erl', a.id]]))) {
    meldung('Aktivität gelöscht.');
    location.hash = '#/aktivitaeten';
  }
}

/* ------------------------------------------------------------------ */
/* Seiten                                                              */
/* ------------------------------------------------------------------ */

function kontext() {
  const wahl = prefs.get('filter', []).filter((c) => M.CATS.includes(c));
  return {
    sitzung, athleten, kontingent, bestand, model, einheiten, zuordnung, hand, prefs, ablage,
    heute: heute(),
    darfPlanen: istTrainer(),
    fuer: istTrainer() ? athlet?.anzeige : null,
    // Kalender und Einheiten
    oeffne: (e) => einheitDialog(e, kontext),
    // Die Kennung steht schon fest: ging beim Speichern nur die Antwort verloren,
    // schreibt der zweite Versuch dieselbe Einheit und keine zweite.
    neu: (tag) => einheitDialog({ tag, sport: prefs.get('sport', 'run'), kennung: neueKennung() }, kontext),
    erledigt: bestand?.werte.erl, hake, protokolliere,
    uebungsnamen: () => uebungsnamen([...einheiten, ...bestand.werte.erl.values()].map((x) => x.uebungen)),
    speichere: speichereEinheit, loesche: loescheEinheit, verschiebe: verschiebeEinheit, kopiere: kopiereWoche, fuegeEin, verknuepfe,
    gemerkt, merke, fuegeEinheitEin,
    hochladen: (dateien) => hochladenDialog(kontext, dateien),
    leereEingang,
    zeichne,
    // Zugänge
    oeffneAthlet: async (id) => { await oeffneAthlet(id); location.hash = '#/'; },
    neuLaden: async () => { if (await sichere(ladeAthleten)) { if (!athlet && athleten.length) await oeffneAthlet(athleten[0].id); zeichne(); } },
    // Ansichten von /training
    acts: wahl.length ? model?.acts.filter((a) => wahl.includes(a.cat)) : model?.acts,
    filtered: wahl.length > 0,
    query: new URLSearchParams(location.hash.split('?')[1] || ''),
    loadDetail: (id) => bestand.detail(id),
    bestSince: {},
    thresholdSource: 'sind hier eingetragen',
    thresholdActions: h('button', { type: 'button', class: 'mini-btn', text: 'Eintragen', onclick: () => schwellenDialog(kontext) }),
  };
}

const WEGE = {
  '': ['kalender', renderKalender],
  uebersicht: ['overview', renderOverview],
  aktivitaeten: ['list', renderList],
  fitness: ['fitness', renderFitness],
  bestleistungen: ['records', renderRecords],
  zugaenge: ['zugaenge', renderZugaenge],
};

function zeigeFilter(an) {
  const da = an ? M.CATS.filter((c) => model.acts.some((a) => a.cat === c)) : [];
  filterbar.hidden = da.length < 2;
  if (filterbar.hidden) return;
  const wahl = new Set(prefs.get('filter', []));
  const setze = (liste) => { prefs.set('filter', liste); zeichne(); };
  filterbar.replaceChildren(
    h('button', { type: 'button', class: `chip${wahl.size ? '' : ' active'}`, 'aria-pressed': String(!wahl.size), text: 'Alle', onclick: () => setze([]) }),
    ...da.map((c) => h('button', {
      type: 'button', class: `chip${wahl.has(c) ? ' active' : ''}`, 'aria-pressed': String(wahl.has(c)),
      onclick: () => { if (wahl.has(c)) wahl.delete(c); else wahl.add(c); setze([...wahl]); },
    }, h('span', { class: 'sport-dot', style: { background: catColor(c) } }), M.CAT_LABEL[c])));
}

const hochladenKnopf = (ctx) => h('button', { type: 'button', class: 'btn hochladen', text: 'Aktivität hochladen', onclick: () => ctx.hochladen() });

const schluesselHinweis = () => h('div', { class: 'kal-hinweis', role: 'status' },
  h('span', {}, h('b', { text: 'Aus Garmin Connect kommt nichts mehr: ' }), `der Schlüssel${istTrainer() ? ` von ${athlet.anzeige}` : ''} ist abgelaufen.`),
  h('button', { type: 'button', class: 'mini-btn', text: 'Was tun?', onclick: () => automatikDialog(kontext) }));

function zeigeAktivitaet(ctx, id) {
  const a = model.byId.get(id);
  document.title = `${a?.name || 'Aktivität'} · Trainingspläne`;
  const host = h('div');
  view.append(host);
  renderActivity(host, ctx, id);                          // Kopf und Kennzahlen stehen sofort, der Verlauf kommt nach
  if (!a) return;
  host.querySelector('.stats-grid')?.after(geplantKarte(a, ctx), ...[uebungenKarte(a, ctx)].filter(Boolean));
  view.append(h('div', { class: 'tp-fuss' },
    h('button', { type: 'button', class: 'mini-btn danger', text: 'Aktivität löschen', onclick: () => loescheAktivitaet(a) })));
}

let letzterWeg = null;
let geplant = false;
/** Nächste Gelegenheit neu zeichnen; mehrere Aufrufe hintereinander zählen als einer. */
function zeichne() {
  if (geplant) return;
  geplant = true;
  queueMicrotask(() => { geplant = false; zeichneJetzt(); });
}

function zeichneJetzt() {
  if (!sitzung) return;
  hideTip();
  // Ohne Athleten gibt es für den Trainer nur eine Seite.
  if (!athlet) history.replaceState(null, '', '#/zugaenge');
  const weg = location.hash.replace(/^#\/?/, '').split('?')[0];
  const teile = weg.split('/');
  const seite = teile[0] === 'zugaenge' && !istTrainer() ? '' : teile[0];
  const y = window.scrollY;
  const ctx = kontext();
  hinweisGezeigt = bestand?.hinweis || null;
  view.replaceChildren();
  document.title = 'Trainingspläne';
  let tab;
  if (seite === 'a' && teile[1]) {
    tab = 'list';
    zeigeFilter(false);
    zeigeAktivitaet(ctx, decodeURIComponent(teile[1]));
  } else {
    const [name, render] = WEGE[seite] || WEGE[''];
    tab = name;
    const ausTraining = !['kalender', 'zugaenge'].includes(name);
    zeigeFilter(ausTraining);
    if (ausTraining && !model.acts.length) {
      view.append(card('Noch keine Aktivitäten', h('div', { class: 'tp-leer' },
        h('p', { class: 'muted', text: 'Sobald die erste Aktivität hochgeladen ist, stehen hier die Auswertungen.' }), hochladenKnopf(ctx))));
    } else {
      if (name === 'kalender' && hinweisGezeigt) view.append(schluesselHinweis());
      render(view, ctx);
      if (name === 'list') view.querySelector('.card-head')?.append(hochladenKnopf(ctx));
    }
  }
  for (const a of document.querySelectorAll('.tabs a')) {
    a.hidden = a.dataset.tab === 'zugaenge' ? !istTrainer() : !athlet;
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, weg === letzterWeg ? y : 0);
  letzterWeg = weg;
}
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && gemerkt && !document.querySelector('dialog[open]')) merke(null); });
document.addEventListener('keydown', pfeiltaste);
window.addEventListener('hashchange', () => {
  if (istTrainer() && /^#\/zugaenge/.test(location.hash)) sichere(ladeAthleten).then(zeichne);
  zeichne();
});

/* ------------------------------------------------------------------ */
/* Athleten                                                            */
/* ------------------------------------------------------------------ */

async function ladeAthleten() {
  ({ nutzer: athleten, kontingent } = await anfrage('/nutzer', { token: sitzung.token }));
  if (athlet && !athleten.some((a) => a.id === athlet.id)) { bestaende.delete(athlet.id); athlet = null; bestand = null; }
  athletWahl.hidden = !athleten.length;
  athletWahl.replaceChildren(...athleten.map((a) => h('option', { value: a.id, text: a.anzeige })));
  if (athlet) athletWahl.value = athlet.id;
}

async function oeffneAthlet(id) {
  const a = istTrainer() ? athleten.find((x) => x.id === id) || athleten[0] : sitzung.ich;
  if (!bestaende.has(a.id)) {
    const b = new Bestand({ athlet: a, schluessel: await S.schluesselFuer(sitzung, a), token: sitzung.token });
    await b.nachsehen();
    b.rekorde = rekordeSpeicher(b);
    b.beobachte(({ arten, eigen }) => {
      if (b !== bestand) return;
      if (arten.has('rekorde') && !eigen) b.rekorde.nachladen();
      if (arten.size === 1 && arten.has('rekorde')) return;  // die Ansicht zeichnet sich selbst
      rechne();
      zeichne();
    });
    bestaende.set(a.id, b);
  } else bestaende.get(a.id).nachsehen().then(leereEingang).catch(() => {});
  athlet = a;
  bestand = bestaende.get(a.id);
  useRekordeStore(bestand.rekorde);
  if (istTrainer()) { athletWahl.value = a.id; prefs.set('athlet', a.id); }
  rechne();
  leereEingang();
}

// Derselbe Fehler soll nicht alle zwei Minuten wieder erscheinen.
let eingangFehler = null;
let hinweisGezeigt = null;
/** Übernehmen, was Geräte inzwischen geschickt haben. */
async function leereEingang() {
  const b = bestand;
  if (!b) return;
  if (b.hinweis !== hinweisGezeigt) zeichne();
  try {
    const r = await abholen(b);
    if (!r) return;
    eingangFehler = null;
    if (b !== bestand) return;
    if (r.neu.length) {
      meldung(r.neu.length === 1 ? `Automatisch übernommen: „${r.neu[0].name}“.` : `${r.neu.length} Aktivitäten automatisch übernommen.`);
    } else if (r.fehler.length) {
      meldung(`Eine automatische Lieferung war nicht lesbar: ${r.fehler[0][1]}.`, { fehler: true, knopf: 'Ansehen', beiKlick: () => automatikDialog(kontext) });
    }
  } catch (e) {
    if (e.status === 401) return abgelaufen();
    if (e.status === 0 || e.message === eingangFehler) return;
    eingangFehler = e.message;
    meldung(`Automatisches Hochladen: ${fehlertext(e)}`, { fehler: true });
  }
}

athletWahl.addEventListener('change', async () => {
  view.classList.add('laedt');
  if (await sichere(() => oeffneAthlet(athletWahl.value))) {
    // Die Seite einer Aktivität gibt es beim anderen Athleten nicht.
    if (/^#\/a\//.test(location.hash)) location.hash = '#/';
    zeichne();
  } else if (athlet) athletWahl.value = athlet.id;
  view.classList.remove('laedt');
});

// Was die andere Seite inzwischen geändert hat: beim Zurückkommen und alle zwei Minuten.
let zuletztGesehen = 0;
function nachsehen() {
  if (!bestand || document.hidden || Date.now() - zuletztGesehen < 15000) return;
  zuletztGesehen = Date.now();
  bestand.nachsehen().then(leereEingang).catch((e) => { if (e.status === 401) abgelaufen(); });
}
document.addEventListener('visibilitychange', nachsehen);
window.addEventListener('focus', nachsehen);
setInterval(nachsehen, 120000);

/* ------------------------------------------------------------------ */
/* Anmeldung                                                           */
/* ------------------------------------------------------------------ */

function bildschirm(...inhalt) {
  filterbar.hidden = true;
  for (const el of [$('tabs'), $('btn-abmelden'), $('fuss'), athletWahl]) el.hidden = true;
  document.title = 'Trainingspläne';
  view.replaceChildren(h('div', { class: 'screen' }, h('div', { class: 'screen-card' }, ...inhalt)));
}

function zeigeFehler(titel, text, nochmal = true) {
  bildschirm(h('h1', { text: titel }), h('p', { text }),
    nochmal ? h('button', { type: 'button', class: 'btn', text: 'Noch einmal versuchen', onclick: start }) : null);
}

/** Formular eines Startbildschirms; `absenden` wirft bei Fehlern. */
function startformular(titel, text, felder, knopf, absenden) {
  const fehler = h('p', { class: 'form-error', role: 'alert' });
  const btn = h('button', { type: 'submit', class: 'btn primary', text: knopf });
  const form = h('form', { class: 'lock-form' }, h('h1', { text: titel }), text ? h('p', { class: 'muted', text }) : null, felder, fehler, btn);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    btn.disabled = true; btn.textContent = 'Einen Moment …'; fehler.textContent = '';
    try { await absenden(); } catch (e) {
      fehler.textContent = fehlertext(e);
      btn.disabled = false; btn.textContent = knopf;
    }
  });
  bildschirm(form);
  form.querySelector('input')?.focus();
  return fehler;
}

const eingabe = (typ, name, platz, mehr = {}) => h('input', { type: typ, name, class: 'input', placeholder: platz, 'aria-label': platz, required: true, autocapitalize: 'none', spellcheck: 'false', ...mehr });

function zeigeAnmeldung(hinweis = '') {
  const name = eingabe('text', 'username', 'Nutzername', { autocomplete: 'username' });
  const pw = eingabe('password', 'password', 'Passwort', { autocomplete: 'current-password' });
  const merken = h('input', { type: 'checkbox' });
  merken.checked = prefs.get('merken', true);
  const fehler = startformular('Trainingspläne', 'Melde dich mit deinem Nutzernamen und Passwort an.', [name, pw,
    h('label', { class: 'check' }, merken, ' Auf diesem Gerät angemeldet bleiben')], 'Anmelden', async () => {
    prefs.set('merken', merken.checked);
    try { sitzung = await S.anmelden(name.value.trim(), pw.value, merken.checked); } catch (e) { pw.select(); throw e; }
    await loslegen();
  });
  fehler.textContent = hinweis;
}

/** Einmalig: das Trainer-Konto. Ausweis ist das Token des Kalenders. */
function zeigeEinrichtung() {
  let bekannt = null;
  try { bekannt = JSON.parse(localStorage.getItem('kalender.sync'))?.token || null; } catch { /* keins */ }
  const token = eingabe('password', 'token', 'Token des Kalenders', { autocomplete: 'off' });
  const name = eingabe('text', 'username', 'Nutzername', { autocomplete: 'username', maxlength: 32 });
  const pw = eingabe('password', 'password', 'Passwort (mindestens 10 Zeichen)', { autocomplete: 'new-password', minlength: 10 });
  const pw2 = eingabe('password', 'password2', 'Passwort wiederholen', { autocomplete: 'new-password' });
  startformular('Trainer-Konto anlegen', bekannt
    ? 'Einmalig. Ausgewiesen bist du über den Kalender-Abgleich auf diesem Gerät. Vergiss das Passwort nicht: ohne es sind alle Pläne unlesbar.'
    : 'Einmalig. Das Token steht in /kalender unter ⋯ → Abgleich. Vergiss das Passwort nicht: ohne es sind alle Pläne unlesbar.',
  [bekannt ? null : token, name, pw, pw2], 'Konto anlegen', async () => {
    if (pw.value !== pw2.value) throw new Hinweis('Die beiden Passwörter sind nicht gleich.');
    await S.einrichten(bekannt || token.value.trim(), name.value.trim(), pw.value);
    sitzung = await S.anmelden(name.value.trim(), pw.value, true);
    await loslegen();
  });
}

function aufraeumen() {
  sitzung = null; athleten = []; athlet = null; bestand = null; model = null; ablage = null; gemerkt = null;
  bestaende.clear();
  useRekordeStore(null);
  for (const d of document.querySelectorAll('dialog')) d.close();
}

function abgelaufen() {
  if (!sitzung) return;
  S.vergiss();
  aufraeumen();
  zeigeAnmeldung('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
}

for (const id of ['btn-abmelden', 'fuss-abmelden']) {
  $(id).addEventListener('click', async () => {
    const alt = sitzung;
    aufraeumen();
    history.replaceState(null, '', '#/');
    // Erst vergessen, dann die Anmeldung zeigen: wer sie sieht und den Tab
    // schließt, muss wirklich abgemeldet sein.
    view.replaceChildren();
    await S.vergiss();
    zeigeAnmeldung();
    await S.abmelden(alt);
  });
}

/** Angemeldet: Daten laden und die Seite zeigen. */
async function loslegen() {
  if (istTrainer()) await ladeAthleten();
  if (!istTrainer() || athleten.length) await oeffneAthlet(prefs.get('athlet'));
  zuletztGesehen = Date.now();
  $('tabs').hidden = false;
  $('btn-abmelden').hidden = false;
  $('fuss').hidden = false;
  $('data-info').textContent = `Angemeldet als ${sitzung.ich.anzeige}${istTrainer() ? ' (Trainer)' : ''}`;
  letzterWeg = null;
  zeichneJetzt();
}

async function start() {
  view.replaceChildren(h('p', { class: 'muted loading', text: 'Lade …' }));
  if (!globalThis.crypto?.subtle || !globalThis.CompressionStream) {
    return zeigeFehler('Nicht verfügbar', 'Dieser Browser ist zu alt für die Seite. Bitte aktualisieren (iPhone: mindestens iOS 16.4).', false);
  }
  if (!SERVER) return zeigeFehler('Noch nicht eingerichtet', 'Die Adresse des Servers fehlt noch (trainingsplaene/js/config.js).', false);
  try {
    sitzung = await S.gemerkte();
    if (sitzung) {
      try {
        // Zugleich die Prüfung, ob die Anmeldung noch gilt.
        await anfrage('/ich', { token: sitzung.token });
        return await loslegen();
      } catch (e) {
        if (e.status !== 401) throw e;
        return abgelaufen();
      }
    }
    const { eingerichtet } = await anfrage('/status');
    return eingerichtet ? zeigeAnmeldung() : zeigeEinrichtung();
  } catch (e) {
    sitzung = null;
    return zeigeFehler('Das hat nicht geklappt', fehlertext(e));
  }
}

ueberallAblegen(() => !!bestand && !document.querySelector('dialog[open]'), (dateien) => hochladenDialog(kontext, dateien));
start();
