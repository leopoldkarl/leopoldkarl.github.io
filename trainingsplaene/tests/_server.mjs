// _server.mjs — der echte Worker-Code (kalender/worker/src) mit einer
// D1-Attrappe auf node:sqlite. Anders als die Attrappe der Kalendertests
// versteht diese SQL: geprüft werden damit auch die Abfragen selbst.

import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../../kalender/worker/src/index.js';

const SCHEMA = new URL('../../kalender/worker/schema.sql', import.meta.url);

export function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(SCHEMA, 'utf8'));
  const gesehen = new Set();                              // alle Abfragen, für die Prüfung der Abfragepläne
  const anweisung = (sql, args = []) => {
    gesehen.add(sql);
    const lauf = () => {
      const st = db.prepare(sql);
      if (/^\s*(SELECT|WITH)/i.test(sql)) return { success: true, results: st.all(...args).map((r) => ({ ...r })), meta: { changes: 0 } };
      const r = st.run(...args);
      return { success: true, results: [], meta: { changes: Number(r.changes) } };
    };
    return {
      bind: (...a) => anweisung(sql, a),
      lauf,
      async first() { return lauf().results[0] ?? null; },
      async all() { return lauf(); },
      async run() { return lauf(); },
    };
  };
  return {
    db, gesehen,
    prepare: (sql) => anweisung(sql),
    async batch(liste) {
      db.exec('BEGIN');
      try {
        const out = liste.map((a) => a.lauf());
        db.exec('COMMIT');
        return out;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

export const API_TOKEN = 'token-des-kalenders';

export function serverAttrappe() {
  const env = { DB: d1(), API_TOKEN, SOPHIA_TOKEN: 'sophia-token' };
  return { env, fetch: (request) => worker.fetch(request, env) };
}
