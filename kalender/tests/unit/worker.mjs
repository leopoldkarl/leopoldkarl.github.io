// worker.mjs — Datenschnittstelle: Namensraum „sophia" und SOPHIA_TOKEN.

import assert from 'node:assert/strict';
import { workerAttrappe } from '../_worker-attrappe.mjs';

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; }
}

const W = workerAttrappe();
const req = (pfad, token, init = {}) => W.fetch(new Request(`https://kalender.test${pfad}`, {
  ...init,
  headers: { Authorization: `Bearer ${token}`, Origin: 'https://leopoldkarl.com', ...(init.headers || {}) },
}));
const put = (pfad, token, baseVersion, blob) => req(pfad, token, {
  method: 'PUT', body: JSON.stringify({ baseVersion, blob }), headers: { 'Content-Type': 'application/json' },
});

console.log('\n— Worker: gemeinsamer Kalender —');

await t('Leos Token darf alles, auch /s/sophia', async () => {
  assert.equal((await put('/state', 'leo-token', 0, { x: 1 })).status, 200);
  assert.equal((await put('/s/sophia/state', 'leo-token', 0, { y: 1 })).status, 200);
});

await t('Sophias Token darf /s/sophia lesen und schreiben', async () => {
  const r = await req('/s/sophia/state', 'sophia-token');
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).blob, { y: 1 });
  assert.equal((await put('/s/sophia/state', 'sophia-token', 1, { y: 2 })).status, 200);
});

await t('Sophias Token kommt an Leos Blöcke nicht heran', async () => {
  assert.equal((await req('/state', 'sophia-token')).status, 401);
  assert.equal((await req('/version', 'sophia-token')).status, 401);
  assert.equal((await put('/state', 'sophia-token', 1, { kaputt: true })).status, 401);
  for (const raum of ['projekte', 'finanzen', 'training']) {
    assert.equal((await req(`/s/${raum}/state`, 'sophia-token')).status, 401, raum);
  }
  assert.deepEqual(JSON.parse(W.env.DB.rows.get('default').blob), { x: 1 });
});

await t('Ohne gesetztes SOPHIA_TOKEN gilt nur Leos Token', async () => {
  const W2 = workerAttrappe({ SOPHIA_TOKEN: '' });
  const r = await W2.fetch(new Request('https://kalender.test/s/sophia/state', { headers: { Authorization: 'Bearer ' } }));
  assert.equal(r.status, 401);
});

await t('Falsches Token, unbekannter Raum', async () => {
  assert.equal((await req('/s/sophia/state', 'falsch')).status, 401);
  assert.equal((await req('/s/fremd/state', 'leo-token')).status, 404);
});

await t('Konflikt im gemeinsamen Block: 409 mit dem aktuellen Stand', async () => {
  const r = await put('/s/sophia/state', 'leo-token', 1, { veraltet: true });
  assert.equal(r.status, 409);
  assert.deepEqual((await r.json()).blob, { y: 2 });
});

console.log(`\n${passed} Prüfungen bestanden.\n`);
