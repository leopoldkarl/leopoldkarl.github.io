// store.js — Zustand + austauschbare Persistenzschicht.
//
// Der Store kennt die Speicherung nicht. Er spricht nur das Adapter-Interface
//     load()   -> Promise<state|null>
//     save(s)  -> Promise<boolean>
//     watch(cb) -> unsubscribe        (optional: Aenderung von aussen)
// Ein spaeterer Server-Adapter (Backend beim Vater, Cloudflare Worker, ...)
// implementiert dieselben Methoden; am uebrigen Code aendert sich nichts.

export const SCHEMA_VERSION = 3;

/** Standardhoehe eines Aufgabenblocks in Pixeln. */
export const DEFAULT_TASK_HEIGHT = 44;
export const MIN_TASK_HEIGHT = 34;
export const MAX_TASK_HEIGHT = 400;

export const DEFAULT_CATEGORIES = [
  { id: 'forschung', name: 'Forschung',  color: '#0ea5a4' },
  { id: 'lehre',     name: 'Lehre',      color: '#6366f1' },
  { id: 'uni',       name: 'Uni-Termine', color: '#0369a1' },
  { id: 'sport',     name: 'Sport',      color: '#f59e0b' },
  { id: 'privat',    name: 'Privat',     color: '#db2777' },
  { id: 'geburtstag', name: 'Geburtstage', color: '#9333ea' },
  { id: 'sonstiges', name: 'Sonstiges',  color: '#64748b' },
];

export function emptyState() {
  return {
    version: SCHEMA_VERSION,
    events: [],
    tasks: [],
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    // Tagebuch: { 'YYYY-MM-DD': { values: {feldId: wert}, entry: 'Freitext' } }
    journal: {},
    // Das Feldschema liegt im Zustand, nicht im Code: so wandert es in die
    // Sicherung und ueberlebt spaetere Aenderungen an der Feldliste.
    journalSchema: DEFAULT_JOURNAL_SCHEMA.map((f) => ({ ...f })),
    // Wochenvorlagen, versioniert: jede Bearbeitung an einem neuen Tag legt
    // eine neue Fassung an, die alte bleibt waehlbar.
    planTemplates: [],
    // Konkrete Wochenplaene je ISO-Woche, konkrete Tagesplaene je Datum.
    // Beide entstehen erst beim ersten Bearbeiten (copy-on-write).
    weekPlans: {},
    dayPlans: {},
    // SS („Simple and Stupid"): je Tag feste Felder mit Freitext und
    // investierten Stunden, { 'YYYY-MM-DD': { feldId: { text, h } } }.
    ss: {},
    settings: {
      defaultCategory: 'forschung',
      scrollHour: 7,
      // Wochenziele des Trainingsplans in Minuten je Sportart. Leer = kein
      // Ziel, dann zeigt die Kachel keine Leiste.
      trainingZiele: {},
    },
  };
}

/* ------------------------------------------------------------------ */
/* Tagebuch-Feldschema                                                 */
/* ------------------------------------------------------------------ */
//
// Typen:
//   number   Zahl mit Einheit
//   scale5   Skala 1-5
//   bool     ja/nein
//   text     einzeilig
//   numtext  Zahl (Minuten) UND ein eigenes Textfeld
//   computed abgeleitet, nicht eingebbar (siehe journal.js)

export const DEFAULT_JOURNAL_SCHEMA = [
  { id: 'schlafzeit',      label: 'Schlafzeit',        type: 'number',   unit: 'h',   step: 0.25 },
  { id: 'mathezeit',       label: 'Mathezeit',         type: 'computed', unit: 'h',   formula: 'mathe' },
  { id: 'sportzeit',       label: 'Sportzeit',         type: 'computed', unit: 'h',   formula: 'sport' },
  // `strip: true` setzt das Feld in die Kopfzeile neben die Gesamtzeiten
  // statt in die lange Feldliste darunter.
  { id: 'tagesevent',      label: 'Tagesevent',        type: 'text',     strip: true },
  { id: 'gluecksmoment',   label: 'Glücksmoment',      type: 'text',     strip: true },
  { id: 'schlafqualitaet', label: 'Schlafqualität',    type: 'scale5' },
  { id: 'klimmzuege',      label: 'Klimmzüge',         type: 'number',   unit: '',    step: 1 },
  { id: 'mobilisation',    label: 'Mobilisation',      type: 'bool' },
  { id: 'kraft',           label: 'Kraft',             type: 'bool' },
  { id: 'kaltedusche',     label: 'Kalte Dusche',      type: 'bool' },
  { id: 'fruehstueck',     label: 'Frühstück',         type: 'text' },
  { id: 'morgenlektuere',  label: 'Morgenlektüre',     type: 'text' },
  { id: 'sport1',          label: 'Sporteinheit 1',    type: 'numtext',  unit: 'min' },
  { id: 'fruehstueck2',    label: 'Frühstück 2',       type: 'text' },
  // Die ID bleibt `papervortrag`: alte Eintraege haengen daran und wuerden
  // beim Umbenennen der ID unsichtbar.
  { id: 'papervortrag',    label: 'Vortrag',           type: 'text' },
  { id: 'arxiv',           label: 'arXiv',             type: 'text' },
  { id: 'paper',           label: 'Paper',             type: 'numtext',  unit: 'min' },
  { id: 'forschung',       label: 'Forschung',         type: 'numtext',  unit: 'min' },
  { id: 'sport2',          label: 'Sporteinheit 2',    type: 'numtext',  unit: 'min' },
  { id: 'mittagessen',     label: 'Mittagessen',       type: 'text' },
  { id: 'nachrichten',     label: 'Nachrichten',       type: 'bool' },
  { id: 'nap',             label: 'Nap',               type: 'number',   unit: 'min', step: 5 },
  { id: 'lehrbuchvortrag', label: 'Lehrbuchvortrag',   type: 'numtext',  unit: 'min' },
  { id: 'lektuere',        label: 'Lektüre',           type: 'numtext',  unit: 'min' },
  { id: 'diverseaufgaben', label: 'Diverse Aufgaben',  type: 'text' },
  { id: 'sport3',          label: 'Sporteinheit 3',    type: 'numtext',  unit: 'min' },
  { id: 'projekt',         label: 'Projekt',           type: 'numtext',  unit: 'min' },
  { id: 'zusatzmathe',     label: 'Zusätzliche Mathezeit', type: 'numtext', unit: 'min' },
  { id: 'dehnen',          label: 'Dehnen',            type: 'bool' },
  { id: 'abendlektuere',   label: 'Abendlektüre',      type: 'text' },
];

export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/* ------------------------------------------------------------------ */
/* Adapter                                                             */
/* ------------------------------------------------------------------ */

/**
 * localStorage-Adapter. Faellt bei blockiertem Storage (Inkognito, strenge
 * Browser-Einstellungen) still auf reinen Arbeitsspeicher zurueck und meldet
 * das ueber `degraded`, damit die UI warnen kann.
 */
export class LocalStorageAdapter {
  constructor(key = 'kalender.v1') {
    this.key = key;
    this.degraded = false;
    this._memory = null;
    // Zuletzt selbst geschriebener oder gesehener Rohtext. Grundlage fuer
    // `poll()`: nur ein davon abweichender Speicherinhalt ist eine fremde
    // Aenderung. Ein Vergleich gegen `JSON.stringify(state)` taete es nicht —
    // der haengt an der Schluesselreihenfolge und meldete Fehlalarme.
    this.lastSeen = null;
  }

  async load() {
    try {
      const raw = localStorage.getItem(this.key);
      this.lastSeen = raw;
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      console.warn('[kalender] localStorage nicht lesbar:', err);
      this.degraded = true;
      return this._memory;
    }
  }

  async save(state) {
    this._memory = state;
    try {
      const text = JSON.stringify(state);
      this.lastSeen = text;
      localStorage.setItem(this.key, text);
      return true;
    } catch (err) {
      console.warn('[kalender] localStorage nicht schreibbar:', err);
      this.degraded = true;
      return false;
    }
  }

  /**
   * Meldet Zustaende, die ein anderes Fenster desselben Browsers in denselben
   * Schluessel geschrieben hat.
   *
   * Das `storage`-Ereignis feuert ausschliesslich in den *anderen* Fenstern,
   * nie in dem, das geschrieben hat — ein Echo auf die eigene Speicherung gibt
   * es also nicht. Andere Schluessel derselben Herkunft (kalender.page,
   * kalender.view, ...) werden ausgefiltert.
   *
   * Ein Server-Adapter wuerde hier pollen oder eine SSE-Verbindung halten; die
   * Signatur bleibt dieselbe.
   */
  watch(cb) {
    if (typeof window === 'undefined') return () => {};
    const handler = (e) => {
      if (e.key !== this.key || e.newValue == null) return;
      let parsed;
      try { parsed = JSON.parse(e.newValue); } catch { return; }
      this.lastSeen = e.newValue;
      cb(parsed);
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }

  /**
   * Nachsehen, ob im Speicher etwas steht, das dieses Fenster nicht selbst
   * geschrieben und auch nicht als Ereignis gesehen hat. Liefert den fremden
   * Zustand oder `null`.
   *
   * Noetig, weil `watch()` nicht lueckenlos ist: ein eingefrorener oder aus
   * dem Vor-/Zurueck-Cache geholter Tab bekommt das `storage`-Ereignis gar
   * nicht erst zugestellt und liefe danach mit veraltetem Stand weiter — mit
   * der Gefahr, beim naechsten Schreiben alles zu ueberschreiben.
   *
   * Eigene, noch nicht gespeicherte Aenderungen aendern den Speicherinhalt
   * nicht und loesen hier folglich nichts aus.
   */
  async poll() {
    let raw;
    try { raw = localStorage.getItem(this.key); } catch { return null; }
    if (raw == null || raw === this.lastSeen) return null;
    this.lastSeen = raw;
    try { return JSON.parse(raw); } catch { return null; }
  }
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export class Store {
  constructor(adapter) {
    this.adapter = adapter;
    this.state = emptyState();
    this._listeners = new Set();
    this._saveTimer = null;
    this.lastSaveOk = true;
  }

  async init() {
    const loaded = await this.adapter.load();
    if (loaded) this.state = migrate(loaded);
    this._emit();
    return this.state;
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    for (const fn of this._listeners) {
      try { fn(this.state); } catch (err) { console.error(err); }
    }
  }

  /** Zustand aendern, Abonnenten benachrichtigen, Speichern entprellen. */
  mutate(fn) {
    fn(this.state);
    this._emit();
    this._scheduleSave();
  }

  _scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(), 250);
  }

  async flush() {
    clearTimeout(this._saveTimer);
    this.lastSaveOk = await this.adapter.save(this.state);
    return this.lastSaveOk;
  }

  /**
   * Einen von aussen gekommenen Zustand uebernehmen (anderes Fenster).
   *
   * Bewusst ohne Speichern: der fremde Zustand steht bereits im Speicher, ein
   * Rueckschreiben wuerde nur zwischen den Fenstern hin- und herschwingen. Eine
   * noch ausstehende *eigene* Speicherung wird dabei verworfen — damit gilt in
   * allen Fenstern dieselbe Regel: der zuletzt geschriebene Zustand gewinnt.
   * Verloren gehen kann nur eine Aenderung aus den letzten 250 ms.
   *
   * Die Felder werden im vorhandenen Objekt ersetzt statt das Objekt selbst,
   * damit Referenzen auf `store.state` gueltig bleiben.
   */
  adoptExternal(raw) {
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    const next = migrate(raw);
    for (const k of Object.keys(this.state)) delete this.state[k];
    Object.assign(this.state, next);
    this._emit();
    return this.state;
  }

  /* ---- Termine ---- */

  addEvent(ev) {
    const full = normalizeEvent({ ...ev, id: ev.id || uid() });
    this.mutate((s) => { s.events.push(full); });
    return full;
  }

  updateEvent(id, patch) {
    this.mutate((s) => {
      const i = s.events.findIndex((e) => e.id === id);
      if (i >= 0) s.events[i] = normalizeEvent({ ...s.events[i], ...patch });
    });
  }

  deleteEvent(id) {
    this.mutate((s) => { s.events = s.events.filter((e) => e.id !== id); });
  }

  /** Einzelne Instanz einer Serie ausnehmen (EXDATE). */
  excludeOccurrence(id, dateYmd) {
    this.mutate((s) => {
      const ev = s.events.find((e) => e.id === id);
      if (!ev) return;
      ev.exdates = Array.from(new Set([...(ev.exdates || []), dateYmd])).sort();
    });
  }

  /* ---- Aufgaben ---- */

  addTask(dateYmd, title) {
    const title_ = String(title).trim();
    if (!title_) return null;
    // Ans Ende der offenen Aufgaben dieses Tages.
    const maxOrder = this.state.tasks
      .filter((x) => x.date === dateYmd)
      .reduce((mx, x) => Math.max(mx, x.order), -1);
    const t = {
      id: uid(),
      date: dateYmd,
      title: title_,
      done: false,
      order: maxOrder + 1,
      height: DEFAULT_TASK_HEIGHT,
    };
    this.mutate((s) => { s.tasks.push(t); });
    return t;
  }

  /**
   * Setzt die Reihenfolge eines Tages neu. `ids` ist die gewuenschte
   * Reihenfolge; alles, was nicht darin steht, behaelt seinen Platz dahinter.
   */
  reorderTasks(dateYmd, ids) {
    this.mutate((s) => {
      const rank = new Map(ids.map((id, i) => [id, i]));
      for (const t of s.tasks) {
        if (t.date !== dateYmd) continue;
        if (rank.has(t.id)) t.order = rank.get(t.id);
        else t.order = ids.length + t.order;
      }
    });
  }

  /** Aufgabe auf einen anderen Tag schieben, an die gewuenschte Position. */
  moveTask(id, dateYmd, index) {
    this.mutate((s) => {
      const t = s.tasks.find((x) => x.id === id);
      if (!t) return;
      t.date = dateYmd;
      const others = s.tasks
        .filter((x) => x.date === dateYmd && x.id !== id)
        .sort((a, b) => a.order - b.order);
      others.splice(Math.max(0, Math.min(index, others.length)), 0, t);
      others.forEach((x, i) => { x.order = i; });
    });
  }

  updateTask(id, patch) {
    this.mutate((s) => {
      const i = s.tasks.findIndex((t) => t.id === id);
      if (i >= 0) s.tasks[i] = { ...s.tasks[i], ...patch };
    });
  }

  deleteTask(id) {
    this.mutate((s) => { s.tasks = s.tasks.filter((t) => t.id !== id); });
  }

  /** Aufgaben eines Tages: offene zuerst, erledigte darunter, je nach Reihenfolge. */
  tasksFor(dateYmd) {
    return this.state.tasks
      .filter((t) => t.date === dateYmd)
      .sort((a, b) => (a.done - b.done) || (a.order - b.order));
  }

  /* ---- Wochenvorlagen ---- */

  /** Neueste zuerst. */
  templatesSorted() {
    return [...this.state.planTemplates].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Die zum Stichtag juengste Vorlage, oder null. */
  templateFor(dateYmd) {
    const candidates = this.state.planTemplates.filter((t) => t.createdAt <= dateYmd);
    if (!candidates.length) return null;
    return candidates.reduce((best, t) => (t.createdAt > best.createdAt ? t : best));
  }

  templateById(id) {
    return this.state.planTemplates.find((t) => t.id === id) || null;
  }

  createTemplate(label, today) {
    const t = normalizeTemplate({ label, createdAt: today });
    this.mutate((s) => { s.planTemplates.push(t); });
    return t;
  }

  /**
   * Aendert eine Vorlage nach dem Versionsprinzip: stammt die Vorlage von
   * heute, wird sie direkt geaendert; ist sie aelter, entsteht zuerst eine
   * Kopie mit dem heutigen Datum, und geaendert wird die Kopie.
   *
   * Absicht: eine Fassung pro Tag. Waere jede einzelne Aenderung eine eigene
   * Fassung, haette man nach einer Bearbeitungssitzung dutzende davon.
   * Rueckgabe: die ID der Fassung, die tatsaechlich geaendert wurde.
   */
  editTemplate(id, today, mutator) {
    let effectiveId = id;
    this.mutate((s) => {
      const i = s.planTemplates.findIndex((t) => t.id === id);
      if (i < 0) return;
      let target = s.planTemplates[i];
      if (target.createdAt !== today) {
        const copy = normalizeTemplate({
          ...JSON.parse(JSON.stringify(target)),
          id: uid(),
          createdAt: today,
        });
        s.planTemplates.push(copy);
        target = copy;
      }
      effectiveId = target.id;
      mutator(target);
    });
    return effectiveId;
  }

  deleteTemplate(id) {
    this.mutate((s) => { s.planTemplates = s.planTemplates.filter((t) => t.id !== id); });
  }

  /* ---- Wochen- und Tagesplaene ---- */

  weekPlan(weekKey) {
    return this.state.weekPlans[weekKey] || null;
  }

  /**
   * Legt den Wochenplan an, falls es ihn noch nicht gibt: Vorlage kopieren,
   * Kalendertermine kopieren. Ab da ist die Woche eigenstaendig.
   */
  ensureWeekPlan(weekKey, dayKeys, templateItemsByDow, eventItemsByDate, templateId) {
    if (this.state.weekPlans[weekKey]) return this.state.weekPlans[weekKey];
    const days = {};
    dayKeys.forEach((date, dow) => {
      const items = [
        ...(templateItemsByDow[dow] || []).map((b) => normalizeItem({ ...b, id: uid(), source: 'template', srcId: b.id })),
        ...(eventItemsByDate[date] || []).map((e) => normalizeItem({ ...e, id: uid(), source: 'event' })),
      ];
      days[date] = sortItems(items);
    });
    const plan = { templateId: templateId || null, materializedAt: new Date().toISOString(), days };
    this.mutate((s) => { s.weekPlans[weekKey] = plan; });
    return plan;
  }

  /** Kalendertermine nachziehen: neue dazu, vorhandene und eigene unangetastet. */
  syncWeekEvents(weekKey, eventItemsByDate) {
    let added = 0;
    this.mutate((s) => {
      const plan = s.weekPlans[weekKey];
      if (!plan) return;
      for (const [date, items] of Object.entries(eventItemsByDate)) {
        if (!plan.days[date]) plan.days[date] = [];
        const known = new Set(plan.days[date].filter((x) => x.source === 'event').map((x) => x.srcId));
        for (const e of items) {
          if (known.has(e.srcId)) continue;
          plan.days[date].push(normalizeItem({ ...e, id: uid(), source: 'event' }));
          added += 1;
        }
        plan.days[date] = sortItems(plan.days[date]);
      }
    });
    return added;
  }

  deleteWeekPlan(weekKey) {
    this.mutate((s) => { delete s.weekPlans[weekKey]; });
  }

  dayPlan(dateYmd) {
    return this.state.dayPlans[dateYmd] || null;
  }

  /** Beim ersten Eingriff den Tag aus dem Wochenplan herauskopieren. */
  ensureDayPlan(dateYmd, itemsFromWeek) {
    if (this.state.dayPlans[dateYmd]) return this.state.dayPlans[dateYmd];
    const plan = {
      materializedAt: new Date().toISOString(),
      items: (itemsFromWeek || []).map((it) => normalizeItem({ ...it, id: uid() })),
    };
    this.mutate((s) => { s.dayPlans[dateYmd] = plan; });
    return plan;
  }

  deleteDayPlan(dateYmd) {
    this.mutate((s) => { delete s.dayPlans[dateYmd]; });
  }

  /* ---- SS ---- */

  ssFor(dateYmd) {
    return this.state.ss[dateYmd] || {};
  }

  /**
   * Ein SS-Feld setzen. `patch` enthaelt `text` und/oder `h`; leere Werte
   * werden entfernt, ein ganz leeres Feld und ein ganz leerer Tag ebenfalls —
   * sonst sammelte der Zustand mit jedem angetippten Feld Leichen an.
   */
  setSs(dateYmd, feldId, patch) {
    this.mutate((s) => {
      const tag = { ...(s.ss[dateYmd] || {}) };
      const feld = { ...(tag[feldId] || {}), ...patch };
      if (!feld.text) delete feld.text;
      if (!(Number(feld.h) > 0)) delete feld.h;
      if (Object.keys(feld).length) tag[feldId] = feld;
      else delete tag[feldId];
      if (Object.keys(tag).length) s.ss[dateYmd] = tag;
      else delete s.ss[dateYmd];
    });
  }

  /* ---- Tagebuch ---- */

  journalFor(dateYmd) {
    return this.state.journal[dateYmd] || { values: {}, entry: '' };
  }

  setJournalValue(dateYmd, fieldId, value) {
    this.mutate((s) => {
      if (!s.journal[dateYmd]) s.journal[dateYmd] = { values: {}, entry: '' };
      if (value === null || value === undefined || value === '') delete s.journal[dateYmd].values[fieldId];
      else s.journal[dateYmd].values[fieldId] = value;
    });
  }

  setJournalEntry(dateYmd, text) {
    this.mutate((s) => {
      if (!s.journal[dateYmd]) s.journal[dateYmd] = { values: {}, entry: '' };
      s.journal[dateYmd].entry = String(text);
    });
  }

  /**
   * Aus Planeintraegen Aufgaben machen: ein Eintrag, eine Aufgabe, in der
   * Reihenfolge der uebergebenen Liste (die Aufrufstelle sortiert sie nach
   * Uhrzeit). Titel, die an diesem Tag schon als Aufgabe stehen, werden
   * uebersprungen — zweimal druecken soll nicht verdoppeln.
   *
   * Die neuen Aufgaben tragen `draft: true`: ihr Titel ist ein Vorschlag,
   * der beim ersten Hineinklicken vollstaendig markiert wird.
   */
  addTasksFromItems(dateYmd, items) {
    let added = 0;
    this.mutate((s) => {
      const amTag = s.tasks.filter((t) => t.date === dateYmd);
      const bekannt = new Set(amTag.map((t) => t.title));
      let next = amTag.reduce((mx, t) => Math.max(mx, t.order), -1);
      for (const it of items) {
        const title = String(it && it.title ? it.title : '').trim();
        if (!title || bekannt.has(title)) continue;
        bekannt.add(title);
        next += 1;
        s.tasks.push({
          id: uid(), date: dateYmd, title, done: false,
          order: next, height: DEFAULT_TASK_HEIGHT, draft: true,
        });
        added += 1;
      }
    });
    return added;
  }

  /** Wie viele offene Aufgaben vor `dateYmd` liegen — fuer Knopf und Anzahl. */
  openTasksBefore(dateYmd) {
    return this.state.tasks.filter((t) => !t.done && t.date < dateYmd).length;
  }

  /**
   * Offene Aufgaben aller Tage vor `dateYmd` auf diesen Tag ziehen.
   *
   * Die Verschobenen landen *hinter* dem, was an diesem Tag schon steht, und
   * behalten untereinander ihre Reihenfolge (aelterer Tag zuerst). Ohne das
   * Neuvergeben von `order` kaemen sie mit ihren alten Nummern an und
   * mischten sich willkuerlich zwischen die vorhandenen Aufgaben — die
   * Reihenfolge ist hier aber die geplante Abarbeitungsfolge und soll nicht
   * durcheinandergeraten.
   */
  carryOverOpenTasks(dateYmd) {
    let moved = 0;
    this.mutate((s) => {
      const umziehend = s.tasks
        .filter((t) => !t.done && t.date < dateYmd)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
      if (!umziehend.length) return;
      let next = s.tasks
        .filter((t) => t.date === dateYmd)
        .reduce((mx, t) => Math.max(mx, t.order), -1);
      for (const t of umziehend) {
        t.date = dateYmd;
        next += 1;
        t.order = next;
        moved += 1;
      }
    });
    return moved;
  }

  /* ---- Kategorien ---- */

  category(id) {
    return this.state.categories.find((c) => c.id === id)
        || { id: 'sonstiges', name: 'Sonstiges', color: '#64748b' };
  }

  /* ---- Backup ---- */

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  /**
   * Backup einlesen.
   *
   * `merge: false` ersetzt den Zustand *vollstaendig*. Aufgezaehlt wird dabei
   * nichts mehr: die Felder werden geloescht und aus dem Backup neu gesetzt.
   * Die frueher aufgezaehlte Fassung liess Tagebuch, Vorlagen und Plaene des
   * Zielgeraets stehen — ein „Backup" stellte also einen Mischzustand her,
   * halb aus der Datei, halb vom Geraet. Genau dieselbe Falle wie beim
   * Rueckgaengigmachen; deshalb hier dieselbe Loesung.
   *
   * `merge: true` fuegt nur hinzu, was es lokal noch nicht gibt: Termine und
   * Aufgaben nach ID, Tagebuchtage und Plaene nach Schluessel. Bei Kollision
   * gewinnt der lokale Stand — Zusammenfuehren auf Feldebene waere geraten.
   */
  importJSON(text, { merge = false } = {}) {
    const parsed = migrate(JSON.parse(text));
    this.mutate((s) => {
      if (!merge) {
        for (const k of Object.keys(s)) delete s[k];
        Object.assign(s, parsed);
        return;
      }
      const known = new Set(s.events.map((e) => e.id));
      for (const e of parsed.events) if (!known.has(e.id)) s.events.push(e);
      const kt = new Set(s.tasks.map((t) => t.id));
      for (const t of parsed.tasks) if (!kt.has(t.id)) s.tasks.push(t);
      const kc = new Set(s.categories.map((c) => c.id));
      for (const c of parsed.categories || []) if (!kc.has(c.id)) s.categories.push(c);
      for (const [key, value] of Object.entries(parsed.journal || {})) {
        if (!(key in s.journal)) s.journal[key] = value;
      }
      for (const [key, value] of Object.entries(parsed.ss || {})) {
        if (!(key in s.ss)) s.ss[key] = value;
      }
      for (const [key, value] of Object.entries(parsed.weekPlans || {})) {
        if (!(key in s.weekPlans)) s.weekPlans[key] = value;
      }
      for (const [key, value] of Object.entries(parsed.dayPlans || {})) {
        if (!(key in s.dayPlans)) s.dayPlans[key] = value;
      }
      const kv = new Set(s.planTemplates.map((t) => t.id));
      for (const t of parsed.planTemplates || []) if (!kv.has(t.id)) s.planTemplates.push(t);
    });
  }
}

/* ------------------------------------------------------------------ */

/**
 * SS-Bestand pruefen: nur Datumsschluessel, nur Text und positive Stunden.
 * Feld-IDs werden nicht gegen die aktuelle Feldliste geprueft — wer ein Feld
 * aus der Liste nimmt, soll dessen alte Eintraege nicht verlieren.
 */
export function normalizeSs(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [tag, felder] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tag) || !felder || typeof felder !== 'object') continue;
    const t = {};
    for (const [id, f] of Object.entries(felder)) {
      if (!f || typeof f !== 'object') continue;
      const feld = {};
      if (typeof f.text === 'string' && f.text) feld.text = f.text;
      const h = Math.round(Number(f.h) * 100) / 100;
      if (Number.isFinite(h) && h > 0) feld.h = h;
      if (Object.keys(feld).length) t[id] = feld;
    }
    if (Object.keys(t).length) out[tag] = t;
  }
  return out;
}

export const SPORTS = ['run', 'ride', 'swim', 'strength', 'other'];
export const SPORT_LABEL = {
  run: 'Laufen', ride: 'Rad', swim: 'Schwimmen', strength: 'Kraft', other: 'Sonstiges',
};
/** Intensitaetsstufen des Trainingsplans — bewusst grob, drei reichen. */
export const INTENSITIES = ['locker', 'schwelle', 'hart'];

/**
 * Plan-Angaben eines Termins oder `null`.
 *
 * `kind` entscheidet, welche Felder ueberhaupt Sinn ergeben: beim Matheplan
 * der Verweis auf Projekt, Meilenstein und Aufgabe, beim Trainingsplan
 * Sportart, Distanz und Intensitaet. Unbekannte `kind`-Werte fallen weg,
 * damit ein kuenftiger dritter Plan keine Altlasten erbt.
 */
export function normalizePlan(plan) {
  if (!plan || typeof plan !== 'object') return null;
  const kind = plan.kind === 'mathe' || plan.kind === 'training' ? plan.kind : null;
  if (!kind) return null;
  const text = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
  if (kind === 'mathe') {
    const out = { kind };
    // Der Bezug ist eine lose Kopplung: Projekt und Aufgabe leben in
    // /projekte. Titel und Projektname werden mitgeschrieben, damit der
    // Termin lesbar bleibt, auch wenn die Projektdaten hier fehlen.
    if (text(plan.projectId, 64)) out.projectId = text(plan.projectId, 64);
    if (text(plan.milestoneId, 64)) out.milestoneId = text(plan.milestoneId, 64);
    if (text(plan.taskId, 64)) out.taskId = text(plan.taskId, 64);
    if (text(plan.projectTitle)) out.projectTitle = text(plan.projectTitle);
    return out;
  }
  const out = { kind };
  out.sport = SPORTS.includes(plan.sport) ? plan.sport : 'other';
  if (INTENSITIES.includes(plan.intensity)) out.intensity = plan.intensity;
  const km = Number(plan.km);
  if (Number.isFinite(km) && km > 0) out.km = Math.round(km * 100) / 100;
  return out;
}

export function normalizeEvent(ev) {
  const out = {
    id: ev.id || uid(),
    title: (ev.title ?? '').toString(),
    allDay: !!ev.allDay,
    start: ev.start,
    end: ev.end,
    category: ev.category || 'sonstiges',
    notes: (ev.notes ?? '').toString(),
    rrule: ev.rrule && ev.rrule.freq && ev.rrule.freq !== 'NONE'
      ? {
          freq: ev.rrule.freq,
          interval: Math.max(1, Number(ev.rrule.interval) || 1),
          byDay: Array.isArray(ev.rrule.byDay) ? [...ev.rrule.byDay].sort((a, b) => a - b) : null,
          count: ev.rrule.count ? Math.max(1, Number(ev.rrule.count)) : null,
          until: ev.rrule.until || null,
          leapFallback: !!ev.rrule.leapFallback,
        }
      : null,
    exdates: Array.isArray(ev.exdates) ? [...ev.exdates] : [],
    // Nur bei Geburtstagen gesetzt: erlaubt, das Alter pro Instanz zu
    // berechnen, statt es fest in den Titel zu schreiben (in einer Serie
    // waere es dann fuer alle Jahre bis auf eines falsch).
    birthYear: Number.isInteger(ev.birthYear) ? ev.birthYear : null,
    // Zusatzangaben der Planungsseiten. Ein Termin bleibt ein Termin — er
    // steht im Kalender wie jeder andere —, traegt aber, wenn er aus dem
    // Mathe- oder Trainingsplan stammt, die Angaben mit, die nur dort
    // dargestellt und bearbeitet werden.
    plan: normalizePlan(ev.plan),
    // Nur im gemeinsamen Kalender Sophia & Leo: Kopie eines Termins aus
    // /kalender, mit dessen ID und dem Fingerabdruck bei der letzten
    // Uebernahme (siehe sophia.js). Fehlt bei allen anderen Terminen.
    ...(ev.quelle && typeof ev.quelle.id === 'string' && ev.quelle.id
      ? { quelle: { id: ev.quelle.id, fp: String(ev.quelle.fp || '') } }
      : {}),
  };
  if (out.allDay) {
    out.start = String(out.start).slice(0, 10);
    out.end = String(out.end || out.start).slice(0, 10);
    if (out.end < out.start) out.end = out.start;
  } else {
    out.start = String(out.start).slice(0, 16);
    out.end = String(out.end || out.start).slice(0, 16);
    if (out.end < out.start) out.end = out.start;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Plan-Eintraege                                                      */
/* ------------------------------------------------------------------ */

/**
 * Ein Eintrag in Vorlage, Wochenplan oder Tagesplan.
 *   source 'template' — aus der Vorlage kopiert
 *   source 'event'    — aus dem Kalender kopiert
 *   source 'own'      — in diesem Plan selbst angelegt
 * `srcId` haelt fest, woraus kopiert wurde; gebraucht wird es nur, um beim
 * erneuten Uebernehmen des Kalenders Doppelte zu erkennen.
 */
export function normalizeItem(it) {
  return {
    id: it.id || uid(),
    title: String(it.title ?? '').trim(),
    start: normHm(it.start),
    end: normHm(it.end),
    category: it.category || 'sonstiges',
    note: String(it.note ?? ''),
    source: ['template', 'event', 'own'].includes(it.source) ? it.source : 'own',
    srcId: it.srcId || null,
    done: !!it.done,
  };
}

function normHm(v) {
  if (v == null || v === '') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v));
  if (!m) return null;
  const h = Number(m[1]); const mi = Number(m[2]);
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** Eintraege mit Uhrzeit zuerst und chronologisch, danach die ohne. */
export function sortItems(items) {
  return [...items].sort((a, b) => {
    if (a.start && b.start) return a.start.localeCompare(b.start) || String(a.title).localeCompare(String(b.title), 'de');
    if (a.start) return -1;
    if (b.start) return 1;
    return 0;
  });
}

export function normalizeTemplate(t) {
  const days = {};
  for (let i = 0; i < 7; i += 1) {
    const list = (t.days && Array.isArray(t.days[i])) ? t.days[i] : [];
    days[i] = list.map(normalizeItem);
  }
  return {
    id: t.id || uid(),
    createdAt: String(t.createdAt || '').slice(0, 10) || '1970-01-01',
    label: String(t.label ?? '').trim() || 'Wochenvorlage',
    days,
  };
}

export function clampHeight(h) {
  const n = Number(h);
  if (!Number.isFinite(n)) return DEFAULT_TASK_HEIGHT;
  return Math.max(MIN_TASK_HEIGHT, Math.min(MAX_TASK_HEIGHT, Math.round(n)));
}

/** Platzhalter fuer spaetere Schema-Migrationen. */
export function migrate(state) {
  const base = emptyState();
  const s = { ...base, ...state };
  s.version = SCHEMA_VERSION;
  s.events = (s.events || []).map(normalizeEvent);
  s.tasks = (s.tasks || []).map((t) => ({
    id: t.id || uid(),
    date: String(t.date).slice(0, 10),
    title: String(t.title ?? ''),
    done: !!t.done,
    order: Number(t.order) || 0,
    height: clampHeight(t.height),
    // `draft` nur mitfuehren, wenn gesetzt: aus dem Tagesplan erzeugte Titel
    // sind Vorschlaege, bis sie einmal geaendert wurden. Das Feld muss hier
    // stehen, sonst faellt es beim naechsten Laden oder beim Abgleich weg.
    ...(t.draft ? { draft: true } : {}),
  }));
  // Alte Staende hatten order = Date.now(); das sind riesige Zahlen, die
  // zwar richtig sortieren, aber nach dem ersten Ziehen mit den neuen
  // kleinen Indizes kollidieren wuerden. Einmalig je Tag neu durchnummerieren.
  const byDay = new Map();
  for (const t of s.tasks) {
    if (!byDay.has(t.date)) byDay.set(t.date, []);
    byDay.get(t.date).push(t);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.order - b.order).forEach((t, i) => { t.order = i; });
  }

  s.planTemplates = Array.isArray(s.planTemplates) ? s.planTemplates.map(normalizeTemplate) : [];
  s.weekPlans = (s.weekPlans && typeof s.weekPlans === 'object') ? s.weekPlans : {};
  s.dayPlans = (s.dayPlans && typeof s.dayPlans === 'object') ? s.dayPlans : {};

  s.ss = normalizeSs(s.ss);
  // Buchfuehrung der Uebernahme aus /kalender (nur im gemeinsamen Kalender).
  if (state.leoImport && typeof state.leoImport === 'object') {
    const b = state.leoImport.bekannt;
    s.leoImport = {
      v: Math.max(0, Number(state.leoImport.v) || 0),
      bekannt: (b && typeof b === 'object')
        ? Object.fromEntries(Object.entries(b).filter(([k, v]) => k && typeof v === 'string'))
        : {},
    };
  } else {
    delete s.leoImport;
  }

  s.journal = (s.journal && typeof s.journal === 'object') ? s.journal : {};
  for (const [k, v] of Object.entries(s.journal)) {
    s.journal[k] = {
      values: (v && typeof v.values === 'object') ? v.values : {},
      entry: String(v?.entry ?? ''),
    };
  }
  // Das Schema wird bei jedem Laden aus der Vorgabe neu aufgebaut, nicht aus
  // dem Bestand ergaenzt. Grund: es gibt keinen Editor dafuer, der gespeicherte
  // Abzug kann also nur veralten — genau das war der Fall, als eine Zeile
  // umbenannt und eine andere entfernt wurde und beides auf dem Geraet
  // trotzdem beim Alten blieb. Die Werte selbst haengen an den Feld-IDs in
  // `journal[datum].values` und bleiben davon unberuehrt; eine entfernte
  // Zeile wird nur nicht mehr angezeigt, ihre Werte stehen weiter im Backup.
  s.journalSchema = DEFAULT_JOURNAL_SCHEMA.map((f) => ({ ...f }));
  if (!Array.isArray(s.categories) || !s.categories.length) {
    s.categories = base.categories;
  } else {
    // Neu hinzugekommene Standardkategorien nachtragen, ohne eigene Farben
    // oder Namen zu ueberschreiben.
    const known = new Set(s.categories.map((c) => c.id));
    for (const c of base.categories) if (!known.has(c.id)) s.categories.push({ ...c });
  }
  s.settings = { ...base.settings, ...(state.settings || {}) };
  const ziele = {};
  for (const [k, v] of Object.entries(s.settings.trainingZiele || {})) {
    const n = Math.round(Number(v));
    if (SPORTS.includes(k) && Number.isFinite(n) && n > 0) ziele[k] = n;
  }
  s.settings.trainingZiele = ziele;
  return s;
}
