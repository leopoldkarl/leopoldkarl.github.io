// sync.mjs — SyncClient gegen den echten Worker-Code (D1-Attrappe).
//
// Festgehalten: eine Änderung, die kommt, während ein Hochladen läuft, wird
// danach noch hochgeladen. Vorher galt sie als erledigt und blieb liegen,
// bis zufällig die nächste Änderung kam.

import assert from 'node:assert/strict';
import { workerAttrappe } from '../_worker-attrappe.mjs';

// localStorage für Node: SyncClient legt dort Einstellungen und Version ab.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};

const { SyncClient, PROFILE, saveConfig, leseStand } = await import('../../js/sync.js');
const { deriveKey, newSalt } = await import('../../js/crypto.js');

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; }
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

function storeAttrappe(state) {
  const subs = new Set();
  return {
    state,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    aendern(fn) { fn(this.state); for (const s of subs) s(this.state); },
  };
}

console.log('\n— Abgleich —');

for (const profil of [PROFILE.kalender, PROFILE.sophia]) {
  await t(`Änderung während eines laufenden Hochladens geht nicht verloren (${profil.keyId})`, async () => {
    mem.clear();
    const W = workerAttrappe();
    // Jede Anfrage braucht 400 ms. Beim ersten Hochladen wird genau dann,
    // wenn die Anfrage unterwegs ist, noch etwas geändert — deterministisch,
    // ohne auf Zeitfenster zu raten.
    let mittendrin = null;
    const langsam = async (url, init) => {
      if (init && init.method === 'PUT' && mittendrin) { const f = mittendrin; mittendrin = null; setTimeout(f, 100); }
      await pause(400);
      return W.fetch(new Request(url, init));
    };
    const config = { url: 'https://kalender.test', token: 'leo-token' };
    saveConfig(config, profil);
    const salt = newSalt();
    const key = { key: await deriveKey('eine lange passphrase', salt), salt };
    const store = storeAttrappe({ events: [{ id: 'a', title: 'eins' }] });
    const sync = new SyncClient({
      store, getKey: async () => key, onRemoteState: () => {}, onStatus: () => {}, fetchImpl: langsam, profil,
    });
    mittendrin = () => store.aendern((s) => { s.events[0].title = 'zwei'; });
    sync.start();                          // leerer Server: lädt sofort hoch
    await pause(4000);
    sync.stop();
    const r = await leseStand(config, key, profil, (u, i) => W.fetch(new Request(u, i)));
    assert.equal(r.state.events[0].title, 'zwei');
    assert.ok(W.env.DB.rows.has(profil.keyId === 'main' ? 'default' : 'sophia'));
  });
}

const { zusammenfuehren } = await import('../../js/zusammenfuehren.js');

await t('Gemeinsamer Kalender: gleichzeitige Einträge zweier Geräte bleiben beide', async () => {
  mem.clear();
  const W = workerAttrappe();
  const f = (u, i) => W.fetch(new Request(u, i));
  const config = { url: 'https://kalender.test', token: 'leo-token' };
  saveConfig(config, PROFILE.sophia);
  const salt = newSalt();
  const key = { key: await deriveKey('gemeinsame passphrase', salt), salt };
  // Zwei Geräte teilen hier den localStorage-Ersatz; jedes braucht seine eigene
  // Version und Basis — also nacheinander, mit gesichertem und zurückgespieltem Stand.
  const mkGeraet = (state) => {
    const store = storeAttrappe(state);
    const sync = new SyncClient({
      store, getKey: async () => key, fetchImpl: f, profil: PROFILE.sophia, zusammenfuehren,
      onRemoteState: (s) => { store.state = JSON.parse(JSON.stringify(s)); }, onStatus: () => {},
    });
    return { store, sync };
  };
  // Gerät A legt an und lädt hoch.
  const A = mkGeraet({ events: [{ id: 'a', title: 'gemeinsam' }] });
  await A.sync.push({ force: true });
  const memA = new Map(mem);
  // Gerät B holt, trägt ein, lädt hoch.
  mem.delete('sophia.syncmeta'); mem.delete('sophia.syncbasis');
  const B = mkGeraet({ events: [] });
  await B.sync.pull();
  B.store.aendern((s) => { s.events.push({ id: 'b', title: 'von B' }); });
  await B.sync.push({ force: true });
  // Gerät A (alter Stand) trägt etwas ein und lädt hoch: 409 -> vereinen.
  for (const [k, v] of memA) mem.set(k, v);
  A.store.aendern((s) => { s.events.push({ id: 'c', title: 'von A' }); });
  await A.sync.push({ force: true });      // 409: B war schneller -> vereinen, dann erneut hoch
  await pause(500);
  const r = await leseStand(config, key, PROFILE.sophia, f);
  assert.deepEqual(r.state.events.map((e) => e.id).sort(), ['a', 'b', 'c']);
  assert.deepEqual(A.store.state.events.map((e) => e.id).sort(), ['a', 'b', 'c']);
  A.sync.stop(); B.sync.stop();
});

console.log(`\n${passed} Prüfungen bestanden.\n`);
