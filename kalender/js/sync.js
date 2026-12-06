// sync.js — Abgleich mit dem Worker.
//
// Aufteilung der Zustaendigkeiten:
//   * `store` bleibt unveraendert und schreibt weiter in den localStorage.
//     Der bleibt der Zwischenspeicher: ohne Netz arbeitet der Kalender
//     vollstaendig weiter.
//   * Dieser Client hoert am Store, verschluesselt den Zustand und schiebt ihn
//     zum Server; umgekehrt holt er ihn und reicht ihn an `onRemoteState`
//     weiter — dieselbe Uebernahme, die schon fuer das zweite Fenster
//     desselben Browsers gebaut ist.
//
// Konfliktregel: der Server zaehlt eine Version. Wer schreibt, nennt den
// Stand, auf dem er aufsetzt. Passt der nicht, antwortet der Server mit 409
// und dem aktuellen Block. Zusammenfuehren kann niemand — der Server sieht
// Chiffrat, und zwei Gesamtzustaende lassen sich nicht sinnvoll mischen —,
// also gewinnt der fremde Stand, und der eigene wird vorher als Sicherung im
// localStorage abgelegt, statt weggeworfen zu werden.

import {
  encryptState, decryptState, deriveKey, newSalt, saltOf, iterationsOf, KDF_ITERATIONS,
} from './crypto.js';

const PUSH_DEBOUNCE = 1500;      // ms nach der letzten Aenderung
const POLL_INTERVAL = 90000;     // ms; 960 Abrufe/Tag, Freigrenze 100 000
const MAX_CONFLICT_COPIES = 3;

/**
 * Wo ein Abgleich seine Einstellungen ablegt und welchen Block er auf dem
 * Server meint. Der eigene Kalender ist `KALENDER` (die Zeile ohne Praefix,
 * Schluessel wie bisher); der gemeinsame Kalender Sophia & Leo hat einen eigenen
 * Block (/s/sophia), eigene Passphrase und eigene Schluessel im Speicher —
 * beide koennen im selben Browser nebeneinander eingerichtet sein.
 */
export const PROFILE = {
  kalender: {
    configKey: 'kalender.sync', metaKey: 'kalender.syncmeta',
    conflictPrefix: 'kalender.conflict.', keyId: 'main', pfad: '',
  },
  sophia: {
    configKey: 'sophia.sync', metaKey: 'sophia.syncmeta',
    conflictPrefix: 'sophia.conflict.', keyId: 'sophia', pfad: '/s/sophia',
    // Letzter mit dem Server geteilter Stand, Grundlage des Zusammenfuehrens
    // (siehe zusammenfuehren.js). Nur hier: im gemeinsamen Kalender schreiben
    // zwei Personen, im eigenen gilt weiter „der Server gewinnt".
    basisKey: 'sophia.syncbasis',
  },
};
const STANDARD = PROFILE.kalender;
export const CONFIG_KEY = STANDARD.configKey;

/* ------------------------------------------------------------------ */
/* Konfiguration                                                       */
/* ------------------------------------------------------------------ */

export function loadConfig(profil = STANDARD) {
  try {
    const raw = localStorage.getItem(profil.configKey);
    if (!raw) return null;
    const c = JSON.parse(raw);
    return (c && c.url && c.token) ? c : null;
  } catch { return null; }
}

export function saveConfig(config, profil = STANDARD) {
  try {
    if (!config) localStorage.removeItem(profil.configKey);
    else localStorage.setItem(profil.configKey, JSON.stringify(config));
    return true;
  } catch { return false; }
}

export function loadMeta(profil = STANDARD) {
  try { return JSON.parse(localStorage.getItem(profil.metaKey)) || { version: 0, updatedAt: null }; }
  catch { return { version: 0, updatedAt: null }; }
}

function saveMeta(meta, profil = STANDARD) {
  try { localStorage.setItem(profil.metaKey, JSON.stringify(meta)); } catch { /* egal */ }
}

/**
 * Alle Schluessel des Speichers. Ueber `length`/`key(i)` statt ueber
 * `Object.keys`: Letzteres funktioniert im Browser nur, weil `localStorage`
 * seine Eintraege als eigene Eigenschaften fuehrt — eine Eigenheit, auf die
 * man sich nicht stuetzen muss.
 */
function allKeys() {
  const out = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i);
    if (k != null) out.push(k);
  }
  return out;
}

/** Die verlierende Fassung eines Konflikts aufheben, damit nichts verschwindet. */
export function keepConflictCopy(state, profil = STANDARD) {
  try {
    const key = `${profil.conflictPrefix}${new Date().toISOString()}`;
    localStorage.setItem(key, JSON.stringify(state));
    const keys = allKeys().filter((k) => k.startsWith(profil.conflictPrefix)).sort();
    while (keys.length > MAX_CONFLICT_COPIES) localStorage.removeItem(keys.shift());
    return key;
  } catch { return null; }
}

export function conflictCopies(profil = STANDARD) {
  try { return allKeys().filter((k) => k.startsWith(profil.conflictPrefix)).sort(); }
  catch { return []; }
}

/* ------------------------------------------------------------------ */
/* Einrichten                                                          */
/* ------------------------------------------------------------------ */

/**
 * Schluessel fuer diese Passphrase herstellen und dabei pruefen, ob sie zu dem
 * passt, was schon auf dem Server liegt.
 *
 * Der wesentliche Punkt: liegt dort bereits ein Block, muss das Salz *aus
 * diesem Block* kommen — sonst entstuende auf jedem Geraet ein anderer
 * Schluessel und niemand koennte den anderen lesen. Und es wird sofort
 * probeweise entschluesselt, damit eine vertippte Passphrase beim Einrichten
 * auffaellt und nicht erst beim ersten Abgleich.
 *
 * @returns {Promise<{key: CryptoKey, salt: Uint8Array, iterations: number,
 *                    version: number, remoteState: object|null}>}
 */
export async function establishKey(config, passphrase, fetchImpl, profil = STANDARD) {
  const f = fetchImpl || ((...a) => globalThis.fetch(...a));
  const url = `${String(config.url).replace(/\/+$/, '')}${profil.pfad}/state`;
  const res = await f(url, { headers: { Authorization: `Bearer ${config.token}` } });
  if (res.status === 401) throw new Error('Das Token wird abgelehnt.');
  if (!res.ok) throw new Error(`Server antwortet ${res.status}.`);
  const body = await res.json();

  if (!body.blob) {
    const salt = newSalt();
    const key = await deriveKey(passphrase, salt);
    return { key, salt, iterations: KDF_ITERATIONS, version: 0, remoteState: null };
  }

  const salt = saltOf(body.blob);
  const iterations = iterationsOf(body.blob);
  const key = await deriveKey(passphrase, salt, iterations);
  let remoteState;
  try {
    remoteState = await decryptState(key, body.blob);
  } catch {
    throw new Error('Die Passphrase passt nicht zu den Daten auf dem Server.');
  }
  return { key, salt, iterations, version: body.version, remoteState };
}

/* ------------------------------------------------------------------ */
/* Client                                                              */
/* ------------------------------------------------------------------ */

export class SyncClient {
  /**
   * @param {object} o
   * @param {{state: object, subscribe: Function}} o.store
   * @param {() => Promise<{key: CryptoKey, salt: Uint8Array}|null>} o.getKey
   * @param {(state: object) => void} o.onRemoteState  Uebernahme eines fremden Standes
   * @param {(status: object) => void} o.onStatus
   * @param {typeof fetch} [o.fetchImpl]
   * @param {object} [o.profil]  PROFILE.kalender (Vorgabe) oder PROFILE.sophia
   * @param {(basis, lokal, fern) => {state: object, konflikte: number}} [o.zusammenfuehren]
   *        Statt „der Server gewinnt": beide Staende vereinen (gemeinsamer Kalender).
   */
  constructor({ store, getKey, onRemoteState, onStatus, fetchImpl, profil = STANDARD, zusammenfuehren = null }) {
    this.profil = profil;
    this.zusammenfuehren = zusammenfuehren && profil.basisKey ? zusammenfuehren : null;
    this._basis = null;
    if (this.zusammenfuehren) {
      try { this._basis = JSON.parse(localStorage.getItem(profil.basisKey)); } catch { this._basis = null; }
    }
    this.store = store;
    this.getKey = getKey;
    this.onRemoteState = onRemoteState;
    this.onStatus = onStatus || (() => {});
    this.fetch = fetchImpl || ((...a) => globalThis.fetch(...a));

    this.config = loadConfig(profil);
    this.meta = loadMeta(profil);
    this.state = 'aus';            // aus | gesperrt | ok | offline | konflikt | fehler
    this.detail = '';
    this.applyingRemote = false;
    this._pushTimer = null;
    this._pollTimer = null;
    this._unsubscribe = null;
    this._busy = null;             // laufende Anfrage, damit sich nichts ueberholt
    this.pendingPush = false;
    // Zaehlt jede lokale Aenderung. Ein Hochladen merkt sich den Stand, mit
    // dem es losgeschickt wurde; kam waehrenddessen eine weitere Aenderung
    // dazu, ist danach noch etwas offen — siehe _push.
    this._rev = 0;
  }

  get enabled() { return !!this.config; }

  _emit(state, detail = '') {
    this.state = state;
    this.detail = detail;
    this.onStatus({ state, detail, version: this.meta.version, updatedAt: this.meta.updatedAt });
  }

  async _request(path, init = {}) {
    const url = `${this.config.url.replace(/\/+$/, '')}${this.profil.pfad}${path}`;
    const res = await this.fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.config.token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
    return res;
  }

  /* ---- Start und Ende ---- */

  start() {
    if (!this.config) { this._emit('aus'); return; }
    this._unsubscribe = this.store.subscribe(() => {
      if (this.applyingRemote) return;          // kein Echo auf eine Uebernahme
      this.schedulePush();
    });
    this._pollTimer = setInterval(() => { this.pull(); }, POLL_INTERVAL);
    this.pull();
  }

  stop() {
    if (this._unsubscribe) this._unsubscribe();
    clearTimeout(this._pushTimer);
    clearInterval(this._pollTimer);
    this._unsubscribe = null;
    this._pushTimer = null;
    this._pollTimer = null;
  }

  schedulePush() {
    this.pendingPush = true;
    this._rev += 1;
    clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => { this.push(); }, PUSH_DEBOUNCE);
  }

  /* ---- Holen ---- */

  /**
   * Nachsehen und, wenn der Server weiter ist, uebernehmen. Ist der Server
   * leer und lokal etwas da, wird stattdessen hochgeladen — das ist der Fall
   * beim allerersten Einrichten.
   */
  async pull() {
    if (!this.config) return false;
    if (this._busy) return this._busy.then(() => false);
    this._busy = this._pull().finally(() => { this._busy = null; });
    return this._busy;
  }

  async _pull() {
    const key = await this.getKey();
    if (!key) { this._emit('gesperrt'); return false; }

    let head;
    try {
      const res = await this._request('/version');
      if (res.status === 401) { this._emit('fehler', 'Token abgelehnt.'); return false; }
      if (!res.ok) { this._emit('fehler', `Server antwortet ${res.status}.`); return false; }
      head = await res.json();
    } catch (err) {
      this._emit('offline', String(err && err.message ? err.message : err));
      return false;
    }

    if (head.version === 0) {
      // Server leer: eigenen Stand hochladen, statt nichts zu tun.
      // Direkt `_push`, nicht `push`: Letzteres sieht die eigene laufende
      // Anfrage in `_busy` und wuerde den Versuch nur auf einen Timer legen.
      await this._push();
      return false;
    }
    if (head.version <= this.meta.version) {
      if (this.pendingPush) await this._push();
      else this._emit('ok');
      return false;
    }

    try {
      const res = await this._request('/state');
      if (!res.ok) { this._emit('fehler', `Server antwortet ${res.status}.`); return false; }
      const body = await res.json();
      const remote = await decryptState(key.key, body.blob);
      // Eigenes noch nicht hochgeladen? Im gemeinsamen Kalender vereinen,
      // statt es mit dem fremden Stand zu ueberschreiben.
      if (this.zusammenfuehren && this.pendingPush) {
        const k = this._vereine(remote, body);
        this._emit(k ? 'konflikt' : 'ok', k
          ? 'Derselbe Termin wurde auf zwei Geräten geändert; die Fassung des Servers gilt, deine liegt als Sicherung im Browser.'
          : '');
        return true;
      }
      this._adopt(remote, body);
      this._emit('ok');
      return true;
    } catch (err) {
      this._emit('fehler', this._explain(err));
      return false;
    }
  }

  _adopt(remoteState, body) {
    this.meta = { version: body.version, updatedAt: body.updatedAt };
    saveMeta(this.meta, this.profil);
    this.applyingRemote = true;
    try { this.onRemoteState(remoteState); } finally { this.applyingRemote = false; }
    this._setBasis(remoteState);
  }

  _setBasis(state) {
    if (!this.zusammenfuehren) return;
    this._basis = JSON.parse(JSON.stringify(state));
    try { localStorage.setItem(this.profil.basisKey, JSON.stringify(this._basis)); } catch { /* egal */ }
  }

  /**
   * Fremden Stand mit dem eigenen vereinen statt ihn zu ersetzen: lokal den
   * vereinten Stand uebernehmen, als Basis den des Servers merken und den
   * vereinten gleich wieder hochladen.
   * @returns {number} Zahl der echten Konflikte (beide Seiten am selben Eintrag)
   */
  _vereine(remoteState, body) {
    const lokal = JSON.parse(JSON.stringify(this.store.state));
    const r = this.zusammenfuehren(this._basis, lokal, remoteState);
    if (r.konflikte) keepConflictCopy(lokal, this.profil);
    this.meta = { version: body.version, updatedAt: body.updatedAt };
    saveMeta(this.meta, this.profil);
    this.applyingRemote = true;
    try { this.onRemoteState(r.state); } finally { this.applyingRemote = false; }
    this._setBasis(remoteState);
    this.pendingPush = true;
    this._rev += 1;
    clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => { this.push(); }, 50);
    return r.konflikte;
  }

  /* ---- Schieben ---- */

  async push({ force = false } = {}) {
    if (!this.config) return false;
    if (!force && !this.pendingPush) return false;
    if (this._busy) {
      // Spaeter noch einmal — ohne `_rev` zu erhoehen: das ist keine neue
      // Aenderung, sonst folgte jedem Zusammenstoss ein leerer Upload.
      clearTimeout(this._pushTimer);
      this._pushTimer = setTimeout(() => { this.push(); }, PUSH_DEBOUNCE);
      return false;
    }
    this._busy = this._push().finally(() => { this._busy = null; });
    return this._busy;
  }

  async _push() {
    const key = await this.getKey();
    if (!key) { this._emit('gesperrt'); return false; }

    clearTimeout(this._pushTimer);
    const rev = this._rev;
    const snapshot = JSON.parse(JSON.stringify(this.store.state));
    let blob;
    try {
      blob = await encryptState(key.key, snapshot, key.salt);
    } catch (err) {
      this._emit('fehler', this._explain(err));
      return false;
    }

    let res;
    try {
      res = await this._request('/state', {
        method: 'PUT',
        body: JSON.stringify({ baseVersion: this.meta.version, blob }),
      });
    } catch (err) {
      // Kein Netz: der lokale Stand steht, der Versuch wiederholt sich beim
      // naechsten Nachsehen.
      this._emit('offline', String(err && err.message ? err.message : err));
      return false;
    }

    if (res.status === 409) {
      const body = await res.json();
      if (this.zusammenfuehren) {
        try {
          const remote = await decryptState(key.key, body.blob);
          const k = this._vereine(remote, body);
          this._emit(k ? 'konflikt' : 'ok', k
            ? 'Derselbe Termin wurde auf zwei Geräten geändert; die Fassung des Servers gilt, deine liegt als Sicherung im Browser.'
            : '');
        } catch (err) {
          this._emit('fehler', this._explain(err));
        }
        return false;
      }
      const backup = keepConflictCopy(snapshot, this.profil);
      try {
        const remote = await decryptState(key.key, body.blob);
        this._adopt(remote, body);
        this.pendingPush = false;
        this._emit('konflikt', backup
          ? 'Ein anderes Gerät war schneller. Der fremde Stand gilt; deiner liegt als Sicherung im Browser.'
          : 'Ein anderes Gerät war schneller. Der fremde Stand gilt.');
      } catch (err) {
        this._emit('fehler', this._explain(err));
      }
      return false;
    }
    if (res.status === 401) { this._emit('fehler', 'Token abgelehnt.'); return false; }
    if (!res.ok) { this._emit('fehler', `Server antwortet ${res.status}.`); return false; }

    const body = await res.json();
    this.meta = { version: body.version, updatedAt: body.updatedAt };
    saveMeta(this.meta, this.profil);
    this._setBasis(snapshot);
    // Nur erledigt, wenn seit dem Losschicken nichts dazukam. Frueher stand
    // hier ein schlichtes `pendingPush = false`: eine Aenderung waehrend der
    // laufenden Anfrage galt damit als hochgeladen, ihr Zeitgeber fand nichts
    // mehr zu tun, und sie blieb liegen, bis zufaellig die naechste kam.
    if (this._rev === rev) {
      this.pendingPush = false;
    } else {
      clearTimeout(this._pushTimer);
      this._pushTimer = setTimeout(() => { this.push(); }, PUSH_DEBOUNCE);
    }
    this._emit('ok');
    return true;
  }

  /* ---- Einrichten ---- */

  /** Erreichbarkeit und Token pruefen, ohne etwas zu schreiben. */
  async check(config) {
    const before = this.config;
    this.config = config;
    try {
      const res = await this._request('/version');
      if (res.status === 401) return { ok: false, error: 'Token wird abgelehnt.' };
      if (!res.ok) return { ok: false, error: `Server antwortet ${res.status}.` };
      const body = await res.json();
      return { ok: true, version: body.version, updatedAt: body.updatedAt };
    } catch (err) {
      return { ok: false, error: `Nicht erreichbar: ${err && err.message ? err.message : err}` };
    } finally {
      this.config = before;
    }
  }

  _explain(err) {
    const m = String(err && err.message ? err.message : err);
    if (/operation-specific reason|OperationError|decrypt/i.test(m)) {
      return 'Der Block lässt sich nicht entschlüsseln — andere Passphrase?';
    }
    return m;
  }

  /** Nach dem Einrichten oder Entsperren neu anlaufen lassen. */
  reconfigure(config) {
    this.stop();
    this.config = config;
    saveConfig(config, this.profil);
    if (!config) {
      this.meta = { version: 0, updatedAt: null };
      saveMeta(this.meta, this.profil);
      this._basis = null;
      if (this.profil.basisKey) { try { localStorage.removeItem(this.profil.basisKey); } catch { /* egal */ } }
      this._emit('aus');
      return;
    }
    this.start();
  }

  /** Den Stand setzen, auf dem dieses Geraet aufsetzt (beim Einrichten). */
  /** Beim Einrichten: den vom Server uebernommenen Stand als gemeinsame Basis merken. */
  merkeBasis(state) { this._setBasis(state); }

  setVersion(version, updatedAt = null) {
    this.meta = { version: Number(version) || 0, updatedAt };
    saveMeta(this.meta, this.profil);
  }

  /** Version zuruecksetzen, damit der naechste Abgleich alles neu holt. */
  forgetVersion() {
    this.meta = { version: 0, updatedAt: null };
    saveMeta(this.meta, this.profil);
  }
}

/**
 * Einen Block nur lesen und entschluesseln, ohne einen Client aufzusetzen und
 * ohne irgendetwas zu schreiben. Gebraucht vom gemeinsamen Kalender, um auf
 * Leos Geraeten dessen eigenen, neuesten Stand als Quelle zu nehmen.
 *
 * @returns {Promise<{version: number, state: object|null}>}
 */
export async function leseStand(config, key, profil = STANDARD, fetchImpl) {
  const f = fetchImpl || ((...a) => globalThis.fetch(...a));
  const url = `${String(config.url).replace(/\/+$/, '')}${profil.pfad}/state`;
  const res = await f(url, { headers: { Authorization: `Bearer ${config.token}` } });
  if (!res.ok) throw new Error(`Server antwortet ${res.status}.`);
  const body = await res.json();
  if (!body.blob) return { version: 0, state: null };
  return { version: body.version, state: await decryptState(key.key, body.blob) };
}
