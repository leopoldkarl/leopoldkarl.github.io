// garmin.mjs — das Abgleich-Programm gegen einen nachgebauten Garmin-Server und
// den echten Worker. Braucht PowerShell (pwsh oder Windows PowerShell); ohne
// sie werden nur Form und Platzhalter geprüft. Aufgabenplanung und
// Schlüsselspeicher gibt es nur unter Windows, hier sind sie Attrappen.

import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { serverAttrappe, API_TOKEN } from '../_server.mjs';
import { t, fertig } from '../_pruefung.mjs';
import { aktivitaet } from '../_fit-schreiben.mjs';
import * as K from '../../js/krypto.js';
import { programm } from '../../js/garmin.js';

const VORLAGE = readFileSync(new URL('../../garmin-abgleich.cmd', import.meta.url), 'utf8');

console.log('\n— Garmin-Abgleich —');

await t('Vorlage: Adresse eingesetzt, Windows-Zeilenenden, kein BOM, cmd-Teil nur ASCII', () => {
  const p = programm(VORLAGE, 'https://kalender.test/tp/eingang/abc_-123');
  assert.ok(p.startsWith('<# : '));
  assert.equal(p.split("$Adresse = 'https://kalender.test/tp/eingang/abc_-123'").length, 2);
  assert.ok(!p.includes('{{'));
  assert.equal(p.replace(/\r\n/g, '').match(/[\r\n]/), null);
  assert.match(p.slice(0, p.indexOf('#>')), /^[\x20-\x7e\r\n]*$/);
  assert.throws(() => programm(VORLAGE, "https://x/'; Remove-Item"));
});

const PWSH = [process.env.PWSH, 'pwsh', 'powershell.exe'].find((p) => p && spawnSync(p, ['-NoProfile', '-Command', '1']).status === 0);
if (!PWSH) { console.log('  --  ohne PowerShell: Ablauf nicht geprüft'); fertig(); process.exit(); }

/* ------------------------------------------------------------------ */

function zip(name, inhalt) {
  const roh = deflateRawSync(inhalt); const n = Buffer.from(name);
  const kopf = (sig, mehr) => { const b = Buffer.alloc(mehr); b.writeUInt32LE(sig, 0); return b; };
  const lokal = kopf(0x04034B50, 30); lokal.writeUInt16LE(8, 8); lokal.writeUInt32LE(roh.length, 18); lokal.writeUInt32LE(inhalt.length, 22); lokal.writeUInt16LE(n.length, 26);
  const zentral = kopf(0x02014B50, 46); zentral.writeUInt16LE(8, 10); zentral.writeUInt32LE(roh.length, 20); zentral.writeUInt32LE(inhalt.length, 24); zentral.writeUInt16LE(n.length, 28);
  const ende = kopf(0x06054B50, 22); ende.writeUInt16LE(1, 8); ende.writeUInt16LE(1, 10); ende.writeUInt32LE(46 + n.length, 12); ende.writeUInt32LE(30 + n.length + roh.length, 16);
  return Buffer.concat([lokal, n, roh, zentral, n, ende]);
}

const tagVor = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const G = { schluessel: 'garmin-schluessel-1', zugang: 'jwt.abc.def', akt: [], anfragen: [] };
const neu = (id, vorTagen, name, datei = true) => G.akt.push({ id, tag: tagVor(vorTagen), name, datei: datei && zip(`${id}_ACTIVITY.fit`, aktivitaet({ art: 'run', start: `${tagVor(vorTagen)}T07:00`, min: 30, km: 6, hf: 140 })) });
const S = serverAttrappe();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const teile = [];
  for await (const x of req) teile.push(x);
  const antworte = (status, typ, inhalt) => { res.writeHead(status, { 'Content-Type': typ }); res.end(inhalt); };
  if (url.pathname.startsWith('/tp/')) {
    if (G.gestoert) return antworte(500, 'application/json', '{}');
    const r = await S.fetch(new Request(url, { method: req.method, headers: req.headers, ...(req.method === 'POST' ? { body: Buffer.concat(teile) } : {}) }));
    return antworte(r.status, 'application/json', Buffer.from(await r.arrayBuffer()));
  }
  G.anfragen.push(`${req.method} ${url.pathname}${url.search}`);
  if (url.pathname.endsWith('/personal-api-key/token')) {
    return req.headers.authorization === `ApiKey ${G.schluessel}` && req.method === 'POST' ? antworte(200, 'text/plain', G.zugang) : antworte(401, 'application/json', '{}');
  }
  if (req.headers.authorization !== `Bearer ${G.zugang}`) return antworte(401, 'application/json', '{}');
  if (url.pathname === '/activitylist-service/activities/search/activities') {
    const q = (k) => url.searchParams.get(k);
    const l = G.akt.filter((a) => a.tag >= q('startDate') && a.tag <= q('endDate')).reverse().slice(+q('start'), +q('start') + +q('limit'));
    return antworte(200, 'application/json', JSON.stringify(l.map((a) => ({ activityId: a.id, activityName: a.name, startTimeLocal: `${a.tag} 07:00:00` }))));
  }
  const a = G.akt.find((x) => url.pathname === `/download-service/files/activity/${x.id}`);
  return a?.datei ? antworte(200, 'application/x-zip-compressed', a.datei) : antworte(404, 'application/json', '{}');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const basis = `http://127.0.0.1:${server.address().port}`;

// Ein Athlet mit Posteingang
const ruf = async (pfad, { token, daten } = {}) => (await S.fetch(new Request(`${basis}/tp${pfad}`, { method: daten ? 'POST' : 'GET', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: daten && JSON.stringify(daten) }))).json();
const id = K.neueKennung(); const roh = K.neuerSchluessel();
const leoId = K.neueKennung();
const zd = await K.zugangsdaten('trainer-passwort', roh, leoId);
await ruf('/einrichten', { token: API_TOKEN, daten: { id: leoId, name: 'leo', ...zd } });
const { token } = await ruf('/anmelden', { daten: { name: 'leo', auth: zd.auth } });
await ruf('/nutzer', { token, daten: { id, name: 'max', ...(await K.zugangsdaten('passwort-von-max', roh, id)), schluesselTrainer: await K.verpacken(await K.alsSchluessel(roh), roh, id, 'trainer') } });
const eingang = () => ruf(`/a/${id}/eingang`, { token });
const E = await K.neuerEinwurf();
await ruf(`/a/${id}/eingang`, { token, daten: { einwurf: E.server } });

const ordner = mkdtempSync(path.join(tmpdir(), 'tp-garmin-'));
const abl = (n) => path.join(ordner, 'Trainingsplaene', n);

/** Das Programm starten, mit vorgegebenen Eingaben; die Windows-Teile sind Attrappen. */
function starte(eingaben, { still = false, aufgabe = 'geht' } = {}) {
  mkdirSync(path.join(ordner, 'Trainingsplaene'), { recursive: true });
  const ps1 = abl('garmin-abgleich.ps1');
  writeFileSync(ps1, `\uFEFF${programm(VORLAGE, `${basis}/tp/eingang/${E.geheim.einwurf}`).replace('https://personal.connectapi.garmin.com', basis)}`);
  const huelle = path.join(ordner, 'huelle.ps1');
  const s = (x) => `'${x.replace(/'/g, "''")}'`;
  writeFileSync(huelle, `\uFEFF$global:Eingaben = New-Object Collections.Queue
${eingaben.map((e) => `$global:Eingaben.Enqueue(${s(e)})`).join('\n')}
function Read-Host($Prompt, [switch]$AsSecureString) { Write-Host "[$Prompt]"; $e = $global:Eingaben.Dequeue(); if ($AsSecureString) { if ($e) { ConvertTo-SecureString $e -AsPlainText -Force } else { New-Object Security.SecureString } } else { $e } }
function Start-Process($x) { Write-Host "[öffnet $x]" }
function New-ScheduledTaskAction($Execute, $Argument) { "$Execute $Argument" }
function New-ScheduledTaskTrigger([switch]$Once, $At, $RepetitionInterval) { "alle $($RepetitionInterval.TotalHours) h" }
function New-ScheduledTaskSettingsSet([switch]$AllowStartIfOnBatteries, [switch]$DontStopIfGoingOnBatteries, [switch]$StartWhenAvailable, $MultipleInstances, $ExecutionTimeLimit) { 's' }
function Register-ScheduledTask([switch]$Force, $TaskName, $Description, $Action, $Trigger, $Settings) { $global:Aktion = $Action; Write-Host "[Aufgabe $TaskName, $Trigger] $Action" }
function Start-ScheduledTask($TaskName) { if (${aufgabe === 'geht' ? '$true' : '$global:Aktion -notmatch "conhost"'}) { & ${s(ps1)} -Still } }
function Unregister-ScheduledTask($TaskName, $Confirm, $ErrorAction) { Write-Host "[Aufgabe entfernt]" }
function Start-Sleep($Seconds) { }
& ${s(ps1)} ${still ? '-Still' : ''}
`);
  return new Promise((ok) => {
    const p = spawn(PWSH, ['-NoProfile', '-NonInteractive', '-File', huelle], { env: { ...process.env, LOCALAPPDATA: ordner, SystemRoot: 'C:\\Windows', DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1', NO_COLOR: '1', NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' } });
    let aus = '';
    for (const x of [p.stdout, p.stderr]) x.on('data', (d) => { aus += d; });
    p.on('close', () => ok(aus.replace(/\x1b\[[0-9;]*m/g, '')));
  });
}

await t('Einrichten: falscher Schlüssel wird bemerkt, dann kommen die letzten 30 Tage', async () => {
  neu(101, 40, 'Zu alt'); neu(102, 12, 'Lauf A'); neu(103, 3, 'Von Hand', false); neu(104, 1, 'Dämmerlauf');
  const aus = await starte(['falsch', '', ` ${G.schluessel} `]);
  assert.match(aus, /nimmt den Schlüssel nicht an/);
  assert.match(aus, /Der Schlüssel passt/);
  assert.match(aus, /übertragen: .*Lauf A[\s\S]*Dämmerlauf/);
  assert.match(aus, /2 Aktivitäten übertragen/);
  assert.match(aus, /alle 2 h\] .*conhost\.exe --headless ".*powershell\.exe" -NoProfile .* -Still/);
  assert.match(aus, /Fertig\./);
  const { einwurf, liste } = await eingang();
  assert.equal(liste.length, 2);
  assert.ok(einwurf.gemeldet && !einwurf.hinweis);
  const { daten } = await ruf(`/a/${id}/eingang/${liste[0].id}/0`, { token });
  assert.deepEqual(Buffer.from(await K.oeffnen(E.geheim.privat, daten, `tp1|eingang|${id}|${liste[0].id}`)), G.akt[1].datei);
});

await t('Von selbst: nur Neues, nichts zweimal', async () => {
  neu(105, 0, 'Lauf B');
  const vorher = G.anfragen.length;
  assert.equal((await starte([], { still: true })).trim(), '');
  await starte([], { still: true });
  assert.equal((await eingang()).liste.length, 3);
  assert.deepEqual(G.anfragen.slice(vorher).filter((x) => x.includes('download')), ['GET /download-service/files/activity/105']);
  assert.match(readFileSync(abl('garmin-protokoll.txt'), 'utf8'), /1 neue Aktivitäten[\s\S]*0 neue Aktivitäten/);
});

await t('Mehr als eine Seite Aktivitäten', async () => {
  for (let i = 0; i < 60; i += 1) neu(200 + i, 2, `Serie ${i}`, false);
  const vorher = G.anfragen.length;
  await starte([], { still: true });
  assert.equal(G.anfragen.slice(vorher).filter((x) => x.includes('download')).length, 60);
});

await t('Server gestört: nichts geht verloren', async () => {
  neu(400, 0, 'Später');
  G.gestoert = true;
  await starte([], { still: true });
  assert.ok(!readFileSync(abl('garmin-stand.json'), 'utf8').includes('"400"'));
  assert.match(readFileSync(abl('garmin-protokoll.txt'), 'utf8').trim().split('\n').pop(), /500/);
  G.gestoert = false;
  await starte([], { still: true });
  assert.equal((await eingang()).liste.length, 4);
});

await t('Abgelaufener Schlüssel: die Seite erfährt es; neuer Schlüssel behebt es', async () => {
  G.schluessel = 'garmin-schluessel-2';
  await starte([], { still: true });
  assert.equal((await eingang()).einwurf.hinweis, 'schluessel');
  assert.match(readFileSync(abl('garmin-protokoll.txt'), 'utf8'), /nimmt den Schlüssel nicht an/);
  const aus = await starte(['2', G.schluessel], { aufgabe: 'nur mit Fenster' });
  assert.match(aus, /schon eingerichtet[\s\S]*Nichts Neues[\s\S]*conhost[\s\S]*\] C:.*powershell\.exe -NoProfile[\s\S]*Fertig/);
  assert.equal((await eingang()).einwurf.hinweis, null);
});

await t('Der Schlüssel steht in keiner Lieferung und nicht im Protokoll; Entfernen räumt auf', async () => {
  for (const f of ['garmin-protokoll.txt', 'garmin-stand.json', 'garmin-schluessel.txt']) assert.ok(!readFileSync(abl(f), 'utf8').includes('garmin-schluessel-'), f);
  assert.ok(!JSON.stringify(S.env.DB.db.prepare('SELECT * FROM tp_einwurf').all()).includes('garmin-schluessel-'));
  await ruf(`/a/${id}/eingang`, { token, daten: { einwurf: null } });
  neu(300, 0, 'Spät');
  assert.match(await starte(['1']), /gilt nicht mehr/);
  assert.match(await starte(['3']), /Aufgabe entfernt[\s\S]*Entfernt\./);
  for (const f of ['garmin-schluessel.txt', 'garmin-stand.json', 'garmin-protokoll.txt', 'garmin-abgleich.ps1']) assert.ok(!existsSync(abl(f)), f);
});

server.close();
rmSync(ordner, { recursive: true, force: true });
fertig();
