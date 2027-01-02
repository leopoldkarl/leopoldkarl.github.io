// api.js — Anfragen an den Worker (kalender/worker/src/trainingsplaene.js).

import { SERVER } from './config.js';

/** Fehler, dessen Text für den Menschen vor der Seite bestimmt ist. */
export class Hinweis extends Error {}

/** status 0 heißt: gar keine Antwort (kein Netz, Server nicht erreichbar). */
export class ApiFehler extends Hinweis {
  constructor(status, text) { super(text); this.status = status; }
}

/**
 * @param {string} pfad   ab /tp, z. B. '/nutzer'
 * @param {{token?: string, daten?: object}} [o]  mit `daten` wird es ein POST
 */
export async function anfrage(pfad, { token, daten } = {}) {
  const kopf = {};
  if (token) kopf.Authorization = `Bearer ${token}`;
  if (daten !== undefined) kopf['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${SERVER}/tp${pfad}`, {
      method: daten === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: kopf,
      body: daten === undefined ? undefined : JSON.stringify(daten),
    });
  } catch {
    throw new ApiFehler(0, 'Keine Verbindung zum Server.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    // Ein Worker ohne diese Schnittstelle kennt /tp nicht.
    if (res.status === 404 && pfad === '/status') throw new ApiFehler(404, 'Der Server kennt die Trainingspläne noch nicht.');
    throw new ApiFehler(res.status, body?.error || `Der Server antwortet ${res.status}.`);
  }
  return body;
}
