// _worker-attrappe.mjs — der echte Worker-Code (worker/src/index.js) mit einer
// D1-Attrappe im Speicher. Geprueft wird damit die Kette Browser →
// Schnittstelle → Speicher, nicht eine nachgebaute Vorstellung davon.

import worker from '../worker/src/index.js';

export function d1Attrappe() {
  const rows = new Map();     // id -> { version, updated_at, blob }
  return {
    rows,
    prepare(sql) {
      return {
        bind(...a) {
          return {
            async first() {
              const r = rows.get(a[0]);
              return r ? { version: r.version, updatedAt: r.updated_at, blob: r.blob } : null;
            },
            async run() {
              // INSERT … ON CONFLICT … WHERE state.version = ?5
              const [id, version, updatedAt, blob, base] = a;
              const cur = rows.get(id);
              if (cur && cur.version !== base) return { meta: { changes: 0 } };
              rows.set(id, { version, updated_at: updatedAt, blob });
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
}

export function workerAttrappe({ API_TOKEN = 'leo-token', SOPHIA_TOKEN = 'sophia-token' } = {}) {
  const env = { DB: d1Attrappe(), API_TOKEN, SOPHIA_TOKEN };
  return {
    env,
    fetch: (request) => worker.fetch(request, env),
  };
}
