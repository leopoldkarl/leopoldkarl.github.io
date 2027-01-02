// server.mjs — Zugänge, Anmeldung und Rechte, mit den echten Modulen des
// Browsers (krypto.js, api.js) gegen den echten Worker-Code.

import assert from 'node:assert/strict';
import { serverAttrappe, API_TOKEN } from '../_server.mjs';
import { t, fertig } from '../_pruefung.mjs';
import { anfrage, ApiFehler } from '../../js/api.js';
import * as K from '../../js/krypto.js';

const S = serverAttrappe();
let adresse = '10.0.0.1';
globalThis.fetch = (url, init = {}) => S.fetch(new Request(new URL(url, 'https://kalender.test'), {
  ...init, cache: undefined, headers: { ...init.headers, 'CF-Connecting-IP': adresse, Origin: 'https://leopoldkarl.com' },
}));

const scheitert = (status, text) => (e) => {
  assert.ok(e instanceof ApiFehler, String(e));
  assert.equal(e.status, status, e.message);
  if (text) assert.match(e.message, text);
  return true;
};

async function anmelden(name, passwort, merken = false) {
  const { salz, iter } = await anfrage(`/salz?name=${encodeURIComponent(name)}`);
  const { auth, kek } = await K.ableiten(passwort, salz, iter);
  const r = await anfrage('/anmelden', { daten: { name, auth, merken } });
  return { ...r, roh: await K.auspacken(kek, r.ich.schluessel, r.ich.id, 'selbst') };
}

const PW = { leo: 'trainer-passwort', max: 'passwort-von-max', eva: 'passwort-von-eva' };
const trainerRoh = K.neuerSchluessel();
let leo; let max; let eva;

async function zugang(name, passwort) {
  const id = K.neueKennung();
  const roh = K.neuerSchluessel();
  const z = await K.zugangsdaten(passwort, roh, id);
  const schluesselTrainer = await K.verpacken(await K.alsSchluessel(trainerRoh), roh, id, 'trainer');
  return (await anfrage('/nutzer', { token: leo.token, daten: { id, name, ...z, schluesselTrainer } })).nutzer;
}

console.log('\n— Server: Einrichten —');

await t('Vor dem Einrichten: kein Trainer, keine Anmeldung', async () => {
  assert.deepEqual(await anfrage('/status'), { eingerichtet: false });
  await assert.rejects(anmelden('leo', PW.leo), scheitert(401));
});

await t('Das Trainer-Konto entsteht nur mit dem Token des Kalenders und nur einmal', async () => {
  const id = K.neueKennung();
  const daten = { id, name: 'Leo', ...(await K.zugangsdaten(PW.leo, trainerRoh, id)) };
  await assert.rejects(anfrage('/einrichten', { daten }), scheitert(401));
  await assert.rejects(anfrage('/einrichten', { token: 'falsch', daten }), scheitert(401));
  await assert.rejects(anfrage('/einrichten', { token: 'sophia-token', daten }), scheitert(401));
  assert.deepEqual(await anfrage('/einrichten', { token: API_TOKEN, daten }), { ok: true });
  assert.deepEqual(await anfrage('/status'), { eingerichtet: true });
  await assert.rejects(anfrage('/einrichten', { token: API_TOKEN, daten: { ...daten, id: K.neueKennung(), name: 'zweiter' } }), scheitert(409));
});

await t('Trainer meldet sich an und packt seinen Schlüssel aus', async () => {
  leo = await anmelden('leo', PW.leo);
  assert.equal(leo.ich.rolle, 'trainer');
  assert.equal(leo.ich.anzeige, 'Leo');
  assert.deepEqual([...leo.roh], [...trainerRoh]);
});

console.log('\n— Server: Zugänge —');

await t('Nur der Trainer legt Zugänge an', async () => {
  await zugang('Max', PW.max);
  await zugang('Eva', PW.eva);
  max = await anmelden('MAX', PW.max);
  eva = await anmelden(' eva ', PW.eva, true);
  assert.equal(max.ich.rolle, 'athlet');
  const daten = { id: K.neueKennung(), name: 'mallory', ...(await K.zugangsdaten('xxxxxxxxxxxx', K.neuerSchluessel(), 'x')), schluesselTrainer: 'AAAA' };
  await assert.rejects(anfrage('/nutzer', { token: max.token, daten }), scheitert(403));
  await assert.rejects(anfrage('/nutzer', { daten }), scheitert(401));
  await assert.rejects(anfrage('/nutzer', { token: max.token }), scheitert(403));
});

await t('Doppelte und unbrauchbare Namen werden abgelehnt', async () => {
  await assert.rejects(zugang('mAx', 'irgendein-passwort'), scheitert(409, /gibt es schon/));
  await assert.rejects(zugang('a', 'irgendein-passwort'), scheitert(400));
  await assert.rejects(zugang('mit leerzeichen', 'irgendein-passwort'), scheitert(400));
  await assert.rejects(zugang('<b>x</b>', 'irgendein-passwort'), scheitert(400));
  await zugang('Jörg', 'umlaute-gehen-auch');
  assert.equal((await anmelden('jörg', 'umlaute-gehen-auch')).ich.anzeige, 'Jörg');
});

await t('Die Liste des Trainers zeigt alle Athleten, und er kann ihre Schlüssel auspacken', async () => {
  const { nutzer } = await anfrage('/nutzer', { token: leo.token });
  assert.deepEqual(nutzer.map((n) => n.anzeige), ['Eva', 'Jörg', 'Max']);
  const m = nutzer.find((n) => n.anzeige === 'Max');
  const roh = await K.auspacken(await K.alsSchluessel(leo.roh), m.schluesselTrainer, m.id, 'trainer');
  assert.deepEqual([...roh], [...max.roh]);
  assert.ok(!JSON.stringify(nutzer).includes('pruef'));
});

await t('Salz für unbekannte Namen: erfunden, aber gleichbleibend und gleich geformt', async () => {
  const a = await anfrage('/salz?name=gibtesnicht');
  const b = await anfrage('/salz?name=gibtesnicht');
  const c = await anfrage('/salz?name=max');
  assert.deepEqual(a, b);
  assert.equal(a.salz.length, c.salz.length);
  assert.equal(a.iter, c.iter);
});

console.log('\n— Server: Einträge und Rechte —');

const pfad = (wer) => `/a/${wer.ich.id}/eintraege`;
const eintrag = async (wer, art, id, wert) => [art, id, await K.verschluesseln(await K.alsSchluessel(wer.roh), wert, `tp1|${wer.ich.id}|${art}|${id}`)];

await t('Trainer schreibt den Plan, Athlet liest ihn', async () => {
  const e = await eintrag(max, 'plan', 'e1', { titel: 'Dauerlauf' });
  assert.deepEqual(await anfrage(pfad(max), { token: leo.token, daten: { setze: [e] } }), { rev: 1 });
  const r = await anfrage(pfad(max), { token: max.token });
  assert.equal(r.rev, 1);
  assert.equal(r.weiter, false);
  assert.equal(r.eintraege.length, 1);
  const wert = await K.entschluesseln(await K.alsSchluessel(max.roh), r.eintraege[0][2], `tp1|${max.ich.id}|plan|e1`);
  assert.deepEqual(wert, { titel: 'Dauerlauf' });
});

await t('Der Server speichert nur Chiffrat', async () => {
  const alles = JSON.stringify(S.env.DB.db.prepare('SELECT * FROM tp_eintrag').all()) + JSON.stringify(S.env.DB.db.prepare('SELECT * FROM tp_nutzer').all());
  assert.ok(!/Dauerlauf|passwort-von/.test(alles));
});

await t('Ein Athlet darf den Plan nicht ändern, aber Aktivitäten hochladen und Einheiten abhaken', async () => {
  const plan = await eintrag(max, 'plan', 'e1', { titel: 'nichts tun' });
  await assert.rejects(anfrage(pfad(max), { token: max.token, daten: { setze: [plan] } }), scheitert(403));
  await assert.rejects(anfrage(pfad(max), { token: max.token, daten: { loesche: [['plan', 'e1']] } }), scheitert(403));
  const akt = await eintrag(max, 'akt', '20270102T080000', { name: 'Lauf' });
  const detail = await eintrag(max, 'detail', '20270102T080000', { streams: {} });
  assert.deepEqual(await anfrage(pfad(max), { token: max.token, daten: { setze: [akt, detail, await eintrag(max, 'erl', 'e1', {})] } }), { rev: 2 });
  // Gemischt mit einer verbotenen Art: gar nichts wird geschrieben.
  const akt2 = await eintrag(max, 'akt', '20270103T080000', { name: 'Lauf' });
  await assert.rejects(anfrage(pfad(max), { token: max.token, daten: { setze: [akt2, plan] } }), scheitert(403));
  assert.equal((await anfrage(pfad(max), { token: max.token })).eintraege.length, 3);
});

await t('Ein Athlet kommt nicht an die Daten eines anderen', async () => {
  const e = await eintrag(eva, 'akt', 'x', {});
  await assert.rejects(anfrage(pfad(max), { token: eva.token }), scheitert(403));
  await assert.rejects(anfrage(pfad(max), { token: eva.token, daten: { setze: [e] } }), scheitert(403));
  await assert.rejects(anfrage(`/a/${max.ich.id}/detail/20270102T080000`, { token: eva.token }), scheitert(403));
  await assert.rejects(anfrage(`/a/${max.ich.id}/detail/20270102T080000`), scheitert(401));
  await assert.rejects(anfrage('/a/gibtesnicht/eintraege', { token: eva.token }), scheitert(403));
  await assert.rejects(anfrage('/a/gibtesnicht/eintraege', { token: leo.token }), scheitert(404));
});

await t('Tokens der übrigen Seiten gelten hier nicht und umgekehrt', async () => {
  await assert.rejects(anfrage(pfad(max), { token: API_TOKEN }), scheitert(401));
  await assert.rejects(anfrage(pfad(max), { token: 'sophia-token' }), scheitert(401));
  for (const p of ['/state', '/version', '/s/training/state', '/s/sophia/state']) {
    const r = await S.fetch(new Request(`https://kalender.test${p}`, { headers: { Authorization: `Bearer ${leo.token}` } }));
    assert.equal(r.status, 401, p);
  }
  const r = await S.fetch(new Request('https://kalender.test/state', { headers: { Authorization: `Bearer ${API_TOKEN}` } }));
  assert.equal(r.status, 200);
});

await t('Verlaufsdaten stehen nicht in der Liste, sondern kommen einzeln', async () => {
  const r = await anfrage(pfad(max), { token: max.token });
  assert.deepEqual(r.eintraege.map((e) => e[0]).sort(), ['akt', 'erl', 'plan']);
  const d = await anfrage(`/a/${max.ich.id}/detail/20270102T080000`, { token: leo.token });
  assert.deepEqual(await K.entschluesseln(await K.alsSchluessel(max.roh), d.daten, `tp1|${max.ich.id}|detail|20270102T080000`), { streams: {} });
  await assert.rejects(anfrage(`/a/${max.ich.id}/detail/fehlt`, { token: max.token }), scheitert(404));
});

await t('Nachsehen seit einem Stand liefert nur Neues, auch Gelöschtes', async () => {
  const vorher = (await anfrage(pfad(max), { token: max.token })).rev;
  assert.deepEqual((await anfrage(`${pfad(max)}?seit=${vorher}`, { token: max.token })).eintraege, []);
  await anfrage(pfad(max), { token: max.token, daten: { loesche: [['akt', '20270102T080000'], ['detail', '20270102T080000']] } });
  const r = await anfrage(`${pfad(max)}?seit=${vorher}`, { token: leo.token });
  assert.deepEqual(r.eintraege, [['akt', '20270102T080000', null]]);
  // Beim ersten Laden stören Gelöschte nicht mehr.
  assert.deepEqual((await anfrage(pfad(max), { token: leo.token })).eintraege.map((e) => e[0]).sort(), ['erl', 'plan']);
});

await t('Viele Einträge kommen in Seiten, vollständig und ohne Doppelte', async () => {
  const daten = 'QUJD';
  for (let i = 0; i < 17; i += 1) {
    const setze = Array.from({ length: 43 }, (_, k) => ['akt', `a${i}-${k}`, daten]);
    await anfrage(pfad(eva), { token: eva.token, daten: { setze } });
  }
  const ids = [];
  let seit = 0; let seiten = 0; let weiter = true;
  while (weiter) {
    const r = await anfrage(`${pfad(eva)}?seit=${seit}`, { token: eva.token });
    ids.push(...r.eintraege.map((e) => e[1]));
    ({ weiter } = r);
    assert.ok(r.rev > seit);
    seit = r.rev; seiten += 1;
  }
  assert.equal(ids.length, 17 * 43);
  assert.equal(new Set(ids).size, 17 * 43);
  assert.ok(seiten >= 3, `${seiten} Seiten`);
});

await t('Der belegte Platz wird mitgezählt und ist begrenzt', async () => {
  const belegt = async (wer) => (await anfrage('/nutzer', { token: leo.token })).nutzer.find((n) => n.id === wer.ich.id).belegt;
  const wirklich = (wer) => S.env.DB.db.prepare('SELECT COALESCE(SUM(LENGTH(daten)), 0) AS n FROM tp_eintrag WHERE athlet = ?').get(wer.ich.id).n;
  for (const wer of [max, eva]) assert.equal(await belegt(wer), wirklich(wer));
  await anfrage(pfad(eva), { token: eva.token, daten: { setze: [['akt', 'a0-0', 'QUJDQUJDQUJD']], loesche: [['akt', 'a0-1'], ['akt', 'gabsnie']] } });
  assert.equal(await belegt(eva), wirklich(eva));
  S.env.DB.db.prepare('UPDATE tp_nutzer SET belegt = 89999999 WHERE id = ?').run(eva.ich.id);
  await assert.rejects(anfrage(pfad(eva), { token: eva.token, daten: { setze: [['akt', 'neu', 'QUJD']] } }), scheitert(413, /voll/));
  await anfrage(pfad(eva), { token: eva.token, daten: { loesche: [['akt', 'a0-0']] } });     // löschen geht immer
});

await t('Unsinnige Anfragen', async () => {
  const wer = { token: eva.token };
  await assert.rejects(anfrage(pfad(eva), { ...wer, daten: {} }), scheitert(400));
  await assert.rejects(anfrage(pfad(eva), { ...wer, daten: { setze: [['quatsch', 'x', 'QUJD']] } }), scheitert(400));
  await assert.rejects(anfrage(pfad(eva), { ...wer, daten: { setze: [['akt', "x' OR 1=1 --", 'QUJD']] } }), scheitert(400));
  await assert.rejects(anfrage(pfad(eva), { ...wer, daten: { setze: [['akt', 'x', null]] } }), scheitert(400));
  await assert.rejects(anfrage(pfad(eva), { ...wer, daten: { setze: Array.from({ length: 51 }, (_, i) => ['akt', `v${i}`, 'QUJD']) } }), scheitert(400));
  await assert.rejects(anfrage(`${pfad(eva)}?seit=-1`, wer), scheitert(400));
  await assert.rejects(anfrage('/gibtesnicht', wer), scheitert(404));
});

console.log('\n— Server: Passwort, Sitzung, Sperre —');

await t('Neues Passwort: altes gilt nicht mehr, Sitzungen enden, Daten bleiben lesbar', async () => {
  const neu = 'neues-passwort-fuer-max';
  const z = await K.zugangsdaten(neu, max.roh, max.ich.id);
  await assert.rejects(anfrage(`/nutzer/${max.ich.id}/passwort`, { token: max.token, daten: z }), scheitert(403));
  await anfrage(`/nutzer/${max.ich.id}/passwort`, { token: leo.token, daten: z });
  await assert.rejects(anfrage('/ich', { token: max.token }), scheitert(401));
  await assert.rejects(anmelden('max', PW.max), scheitert(401));
  const alt = max;
  max = await anmelden('max', neu);
  assert.deepEqual([...max.roh], [...alt.roh]);
});

await t('Der Trainer ändert sein eigenes Passwort und bleibt auf diesem Gerät angemeldet', async () => {
  const zweites = await anmelden('leo', PW.leo);
  await anfrage(`/nutzer/${leo.ich.id}/passwort`, { token: leo.token, daten: await K.zugangsdaten('trainer-neu-neu', leo.roh, leo.ich.id) });
  assert.equal((await anfrage('/ich', { token: leo.token })).ich.anzeige, 'Leo');
  await assert.rejects(anfrage('/ich', { token: zweites.token }), scheitert(401));
  assert.deepEqual([...(await anmelden('leo', 'trainer-neu-neu')).roh], [...trainerRoh]);
});

await t('Abmelden beendet die Sitzung, abgelaufene gelten nicht', async () => {
  const s = await anmelden('eva', PW.eva);
  await anfrage('/abmelden', { token: s.token, daten: {} });
  await assert.rejects(anfrage('/ich', { token: s.token }), scheitert(401));
  const kurz = await anmelden('eva', PW.eva);
  const lang = await anmelden('eva', PW.eva, true);
  assert.ok(lang.ablauf - kurz.ablauf > 100 * 86400000);
  S.env.DB.db.exec(`UPDATE tp_sitzung SET ablauf = ${Date.now() - 1}`);
  await assert.rejects(anfrage('/ich', { token: kurz.token }), scheitert(401));
  eva = await anmelden('eva', PW.eva);
  leo = { ...leo, ...(await anmelden('leo', 'trainer-neu-neu')) };
});

await t('Nach acht falschen Passwörtern ist Pause — nur für diese Adresse', async () => {
  const auth = 'QUJDREVG';
  for (let i = 0; i < 8; i += 1) await assert.rejects(anfrage('/anmelden', { daten: { name: 'eva', auth } }), scheitert(401));
  await assert.rejects(anfrage('/anmelden', { daten: { name: 'eva', auth } }), scheitert(429, /15 Minuten/));
  await assert.rejects(anmelden('eva', PW.eva), scheitert(429));          // auch mit dem richtigen
  adresse = '10.0.0.2';
  assert.equal((await anmelden('eva', PW.eva)).ich.anzeige, 'Eva');
  adresse = '10.0.0.1';
  S.env.DB.db.exec(`UPDATE tp_fehlversuch SET bis = ${Date.now() - 1}`);
  assert.equal((await anmelden('eva', PW.eva)).ich.anzeige, 'Eva');
  assert.ok(!JSON.stringify(S.env.DB.db.prepare('SELECT k FROM tp_fehlversuch').all()).includes('10.0.0'));
});

/* Posteingang: was Geräte von selbst schicken */

const wirf = (einwurf, bytes, methode = 'POST') => S.fetch(new Request(`https://kalender.test/tp/eingang/${einwurf}`, { method: methode, ...(methode === 'POST' ? { body: bytes } : {}) }));
const eingang = (wer) => `/a/${wer.ich.id}/eingang`;
const zufall = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536)); return b; };
async function holeAb(wer, token, privat, { id, teile }) {
  let text = '';
  for (let i = 0; i < teile; i += 1) text += (await anfrage(`${eingang(wer)}/${id}/${i}`, { token })).daten;
  return K.oeffnen(privat, text, `tp1|eingang|${wer.ich.id}|${id}`);
}
let schlitz;

await t('Posteingang: einwerfen kann, wer die Adresse hat; öffnen nur, wer den privaten Schlüssel hat', async () => {
  max = await anmelden('max', 'neues-passwort-fuer-max');
  schlitz = await K.neuerEinwurf();
  assert.match(schlitz.geheim.einwurf, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await wirf(schlitz.geheim.einwurf, zufall(900))).status, 404);
  await anfrage(eingang(max), { token: max.token, daten: { einwurf: schlitz.server } });
  assert.deepEqual((await anfrage(eingang(max), { token: max.token })).liste, []);

  const klein = new TextEncoder().encode(`GEHEIMER LAUF ${'x'.repeat(900)}`);
  const gross = zufall(2_700_000);
  assert.deepEqual(await (await wirf(schlitz.geheim.einwurf, klein)).json(), { ok: true, neu: true });
  assert.deepEqual(await (await wirf(schlitz.geheim.einwurf, gross)).json(), { ok: true, neu: true });
  const { einwurf, liste } = await anfrage(eingang(max), { token: leo.token });
  assert.ok(einwurf.gemeldet && einwurf.geliefert);
  assert.deepEqual(liste.map((x) => x.teile).sort(), [1, 3]);
  assert.deepEqual(await holeAb(max, max.token, schlitz.geheim.privat, liste.find((x) => x.teile === 1)), klein);
  assert.deepEqual(await holeAb(max, leo.token, schlitz.geheim.privat, liste.find((x) => x.teile === 3)), gross);
  await assert.rejects(holeAb(max, max.token, (await K.neuerEinwurf()).geheim.privat, liste[0]));
  assert.equal((await anfrage(`/a/${max.ich.id}/eintraege?seit=0`, { token: max.token })).eingang, 2);

  const db = JSON.stringify([S.env.DB.db.prepare('SELECT * FROM tp_eingang').all(), S.env.DB.db.prepare('SELECT * FROM tp_einwurf').all()]);
  for (const x of ['GEHEIMER', btoa('GEHEIMER LAUF').slice(0, 12), schlitz.geheim.einwurf, schlitz.geheim.privat.slice(-40)]) assert.ok(!db.includes(x), x);
});

await t('Posteingang: Wiederholtes, Leeres, zu Großes und ein voller Kasten', async () => {
  const einwurf = schlitz.geheim.einwurf;
  const klein = new TextEncoder().encode(`GEHEIMER LAUF ${'x'.repeat(900)}`);
  assert.deepEqual(await (await wirf(einwurf, klein)).json(), { ok: true, neu: false });
  assert.deepEqual(await (await wirf(einwurf, '{"data":{"workouts":[]}}')).json(), { ok: true, neu: false });
  assert.deepEqual(await (await wirf(einwurf, null, 'GET')).json(), { ok: true });
  assert.equal((await wirf(einwurf, null, 'PUT')).status, 405);
  assert.equal((await wirf(einwurf, zufall(12_000_001))).status, 413);
  let letzte;
  for (let i = 0; i < 4; i += 1) letzte = await wirf(einwurf, zufall(9_000_000));
  assert.equal(letzte.status, 507);
  assert.match((await letzte.json()).error, /voll/);

  const { liste } = await anfrage(eingang(max), { token: max.token });
  const [erste, ...rest] = liste;
  await anfrage(eingang(max), { token: max.token, daten: { fertig: rest.map((x) => x.id), unlesbar: [erste.id] } });
  assert.deepEqual((await anfrage(eingang(max), { token: max.token })).liste.map((x) => [x.id, x.unlesbar]), [[erste.id, 1]]);
  assert.equal((await anfrage(`/a/${max.ich.id}/eintraege?seit=0`, { token: max.token })).eingang, 0);
  assert.equal(S.env.DB.db.prepare('SELECT count(*) AS n FROM tp_eingang').get().n, erste.teile);
  await assert.rejects(anfrage(eingang(max), { token: max.token, daten: {} }), scheitert(400));
});

await t('Posteingang: nur für den Athleten selbst und den Trainer; eine neue Adresse löst die alte ab', async () => {
  const { liste } = await anfrage(eingang(max), { token: max.token });
  for (const pfad_ of [eingang(max), `${eingang(max)}/${liste[0].id}/0`]) {
    await assert.rejects(anfrage(pfad_, { token: eva.token }), scheitert(403));
    await assert.rejects(anfrage(pfad_), scheitert(401));
  }
  await assert.rejects(anfrage(eingang(max), { token: eva.token, daten: { einwurf: null } }), scheitert(403));
  await assert.rejects(anfrage(eingang(max), { token: max.token, daten: { einwurf: { hash: 'x', pub: 'y' } } }), scheitert(400));

  const neu = await K.neuerEinwurf();
  await anfrage(eingang(max), { token: leo.token, daten: { einwurf: neu.server } });
  assert.equal((await wirf(schlitz.geheim.einwurf, zufall(900))).status, 404);
  assert.equal((await wirf(neu.geheim.einwurf, zufall(900))).status, 200);
  await anfrage(eingang(max), { token: max.token, daten: { einwurf: null } });
  assert.equal((await wirf(neu.geheim.einwurf, zufall(900))).status, 404);
  assert.deepEqual(await anfrage(eingang(max), { token: max.token }), { einwurf: null, liste: [] });

  schlitz = await K.neuerEinwurf();
  await anfrage(eingang(eva), { token: eva.token, daten: { einwurf: schlitz.server } });
  assert.equal((await wirf(schlitz.geheim.einwurf, zufall(900))).status, 200);
});

await t('Zugang löschen nimmt alle Daten mit; der Trainer selbst ist nicht löschbar', async () => {
  max = await anmelden('max', 'neues-passwort-fuer-max');
  await assert.rejects(anfrage(`/nutzer/${eva.ich.id}/loeschen`, { token: max.token, daten: {} }), scheitert(403));
  await assert.rejects(anfrage(`/nutzer/${leo.ich.id}/loeschen`, { token: leo.token, daten: {} }), scheitert(404));
  await anfrage(`/nutzer/${eva.ich.id}/loeschen`, { token: leo.token, daten: {} });
  await assert.rejects(anfrage('/ich', { token: eva.token }), scheitert(401));
  for (const tab of ['tp_eintrag', 'tp_einwurf', 'tp_eingang', 'tp_eingang_marke']) assert.equal(S.env.DB.db.prepare(`SELECT count(*) AS n FROM ${tab} WHERE athlet = ?`).get(eva.ich.id).n, 0);
  assert.equal((await wirf(schlitz.geheim.einwurf, zufall(900))).status, 404);
  assert.deepEqual((await anfrage('/nutzer', { token: leo.token })).nutzer.map((n) => n.anzeige), ['Jörg', 'Max']);
});

await t('Keine Abfrage liest den ganzen Bestand: D1 zählt Zeilen, und das Tageskontingent gehört auch dem Kalender', () => {
  const { db, gesehen } = S.env.DB;
  const wege = [...gesehen].filter((sql) => /tp_eintrag/.test(sql) && !/^\s*(CREATE|DELETE)/.test(sql)).flatMap((sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all()
    .map((r) => r.detail).filter((d) => /tp_eintrag/.test(d)));
  assert.ok(wege.length >= 3);
  for (const w of wege) assert.match(w, /^SEARCH .*\(athlet=\? AND (rev>\?|art=\? AND id=\?)\)$/);
});

await t('Passwortvorschläge: zwölf gut lesbare Zeichen, jedes Mal andere', () => {
  const a = Array.from({ length: 200 }, K.passwortVorschlag);
  assert.equal(new Set(a).size, 200);
  for (const p of a) assert.match(p, /^([a-hjkmnp-z2-9]{3}-){3}[a-hjkmnp-z2-9]{3}$/);
});

fertig();
