// ablauf.mjs — die Seite im Browser, vom Einrichten bis zum Abmelden.
//
// Der Server ist der echte Worker-Code mit SQLite (tests/_server.mjs), über
// page.route eingehängt; abgeleitet, ver- und entschlüsselt wird echt im
// Browser. Jeder Browser-Kontext steht für ein Gerät. Die Uhr steht auf
// Donnerstag, 7. Jänner 2027, 12 Uhr.
//
// Dieselben Schritte gegen die echte Laufzeitumgebung von Cloudflare, mit
// leerer lokaler Datenbank:
//   in kalender/worker:  npx wrangler dev --var API_TOKEN:token-des-kalenders
//   node trainingsplaene/tests/browser/ablauf.mjs http://127.0.0.1:8787

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium as holeChromium } from '../../../kalender/tests/_playwright.mjs';
import { serverAttrappe, API_TOKEN } from '../_server.mjs';
import { aktivitaet, zip } from '../_fit-schreiben.mjs';
import { training, lieferung } from '../_apple.mjs';
import { t as pruefe, fertig } from '../_pruefung.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SERVER = 'https://server.test';
const JETZT = new Date('2027-01-07T12:00:00+01:00');
const TYP = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

const statisch = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = path.join(REPO, decodeURIComponent(url.pathname));
  if ((await stat(p).catch(() => null))?.isDirectory()) p = path.join(p, 'index.html');
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': TYP[path.extname(p)] || 'application/octet-stream' }).end(b); } catch { res.writeHead(404).end(); }
});
// Der Worker antwortet nur erlaubten Herkünften; lokal ist das Port 8765.
const BASIS = 'http://127.0.0.1:8765';
await new Promise((ok, nein) => { statisch.once('error', nein).listen(8765, '127.0.0.1', ok); });
const SEITE = `${BASIS}/trainingspl%C3%A4ne/`;

const WRANGLER = process.argv[2];
const S = WRANGLER ? { fetch: (r) => fetch(new Request(r.url.replace(SERVER, WRANGLER), r)) } : serverAttrappe();
let netz = true;                                          // false: Server nicht erreichbar
const browser = await (await holeChromium()).launch();
const fehler = [];
const seiten = [];

/** Die Schritte bauen aufeinander auf: nach dem ersten Fehler ist Schluss. */
async function t(name, fn) {
  await pruefe(name, fn);
  if (!process.exitCode) return;
  for (const [i, p] of seiten.entries()) if (!p.isClosed()) await p.screenshot({ path: path.join(tmpdir(), `trainingsplaene-${i}.png`) }).catch(() => {});
  console.error(`Abbruch. Bilder der offenen Seiten: ${path.join(tmpdir(), 'trainingsplaene-*.png')}\n${fehler.join('\n')}`);
  process.exit(1);
}

async function geraet(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna', ...o });
  ctx.setDefaultTimeout(15000);
  await ctx.clock.setFixedTime(JETZT);
  await ctx.route(/fonts\.g|openstreetmap/, (r) => r.abort());
  await ctx.route('**/trainingsplaene/js/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const SERVER = '${SERVER}';` }));
  await ctx.route(`${SERVER}/**`, async (route) => {
    if (!netz) { await route.abort(); return; }
    const r = route.request();
    const res = await S.fetch(new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.method() === 'POST' ? r.postData() : undefined }));
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  });
  return ctx;
}

async function oeffne(ctx, weg = '') {
  const p = await ctx.newPage();
  seiten.push(p);
  p.on('pageerror', (e) => fehler.push(e.stack));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/ERR_FAILED|status of 4\d\d/.test(m.text())) fehler.push(m.text()); });
  await p.goto(SEITE + weg);
  return p;
}

async function anmelden(p, name, passwort, merken = true) {
  await p.waitForSelector('input[name=username]');
  await p.fill('input[name=username]', name);
  await p.fill('input[name=password]', passwort);
  await p.setChecked('input[type=checkbox]', merken);
  await p.click('button[type=submit]');
}

const zelle = (p, tag) => p.locator(`.kal-tag[data-tag="${tag}"]`);
const einheit = (p, titel) => p.locator('.eh', { hasText: titel });
const zu = (p) => p.waitForFunction(() => !document.querySelector('dialog[open]'));
const weg = (p, hash) => p.evaluate((h) => { location.hash = h; }, hash);

/** Neue Einheit über den Dialog eintragen. */
async function eintragen(p, tag, { sport = 'Laufen', titel, dauer, km, int, text }) {
  await zelle(p, tag).hover();
  await zelle(p, tag).locator('.kal-plus').click();
  const d = p.locator('dialog[open]');
  await d.locator('.chip', { hasText: sport }).click();
  if (titel) await d.getByLabel('Titel').fill(titel);
  if (dauer) await d.getByLabel('Dauer').fill(dauer);
  if (km) await d.getByLabel('Distanz').fill(km);
  if (int) await d.locator('.segmented button', { hasText: int }).click();
  if (text) await d.getByLabel('Beschreibung').fill(text);
  await d.locator('button[type=submit]').click();
  await zu(p);
}

const datei = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) });
async function hochladen(p, ...dateien) {
  await p.locator('.btn.hochladen').click();
  await p.setInputFiles('#tp-datei', dateien);
  await p.waitForSelector('.tp-zeile');
  const text = await p.locator('dialog[open] .tp-stand').innerText();
  const zeilen = await p.locator('dialog[open] .tp-zeile').allInnerTexts();
  await p.locator('dialog[open] .dlg-foot .btn').click();
  await zu(p);
  return { text, zeilen: zeilen.map((z) => z.replace(/\s+/g, ' ')) };
}

const MO = '2027-01-04'; const DI = '2027-01-05'; const MI = '2027-01-06'; const DO = '2027-01-07'; const SA = '2027-01-09'; const SO = '2027-01-10';
let leo; let leoCtx; let max; let maxCtx;
const PW = {};

console.log('\n— Einrichten und Zugänge —');

await t('Trainer-Konto anlegen: das Token kommt aus dem Kalender dieses Browsers', async () => {
  leoCtx = await geraet();
  await leoCtx.addInitScript((tok) => localStorage.setItem('kalender.sync', JSON.stringify({ url: 'https://x', token: tok })), API_TOKEN);
  leo = await oeffne(leoCtx);
  await leo.waitForSelector('h1:has-text("Trainer-Konto anlegen")');
  assert.equal(await leo.locator('input[name=token]').count(), 0);
  await leo.fill('input[name=username]', 'Leo');
  await leo.fill('input[name=password]', 'trainer-passwort');
  await leo.fill('input[name=password2]', 'vertippt');
  await leo.click('button[type=submit]');
  await leo.waitForSelector('.form-error:has-text("nicht gleich")');
  await leo.fill('input[name=password2]', 'trainer-passwort');
  await leo.click('button[type=submit]');
  await leo.waitForSelector('text=Noch keine Zugänge');
});

await t('Zwei Zugänge anlegen; das vorgeschlagene Passwort gilt, und die Seite bleibt bei den Zugängen', async () => {
  for (const name of ['Max', 'Eva']) {
    await leo.getByPlaceholder('z. B. max').fill(name);
    PW[name] = await leo.getByLabel('Passwort', { exact: true }).inputValue();
    await leo.click('text=Zugang anlegen');
    const text = await leo.locator('.tp-weiter').innerText();
    assert.match(text, /https:\/\/leopoldkarl\.com\/trainingsplaene/);
    assert.ok(text.includes(`Nutzername: ${name}`) && text.includes(PW[name]));
    await leo.click('dialog[open] >> text=Fertig');
    await leo.waitForSelector(`table >> text=${name}`);
  }
  assert.match(leo.url(), /#\/zugaenge$/);
  await leo.getByPlaceholder('z. B. max').fill('max');
  await leo.click('text=Zugang anlegen');
  await leo.waitForSelector('.form-error:has-text("gibt es schon")');
});

console.log('\n— Plan schreiben (Trainer) —');

await t('Die erste Seite ist der Kalender des laufenden Monats', async () => {
  await leo.goto(SEITE);
  await leo.waitForSelector('.kal');
  assert.equal(await leo.locator('.kal-titel').innerText(), 'Jänner 2027');
  assert.equal(await leo.locator('.tabs a[aria-current=page]').innerText(), 'Kalender');
  await leo.selectOption('#athlet', { label: 'Max' });
  await leo.waitForFunction(() => !document.querySelector('#view.laedt'));
});

await t('Pfeiltasten blättern um einen Monat oder eine Woche, aber nicht in Fenstern und nicht mit Alt', async () => {
  const titel = () => leo.locator('.kal-titel').innerText();
  const taste = async (k, erwartet) => { await leo.keyboard.press(k); await leo.waitForTimeout(60); assert.equal(await titel(), erwartet, k); };
  // Direkt nach der Wahl des Athleten steht der Fokus noch auf der Auswahl.
  await leo.locator('#athlet').focus();
  await taste('ArrowRight', 'Februar 2027');
  assert.equal(await leo.locator('#athlet option:checked').innerText(), 'Max');
  await taste('ArrowLeft', 'Jänner 2027');
  await taste('ArrowLeft', 'Dezember 2026');
  await leo.click('.kal-blaettern >> text=Heute');
  await leo.locator('.segmented >> text=Woche').click();
  await taste('ArrowLeft', '28. Dez. – 3. Jän. 2027');
  await taste('ArrowRight', '4. – 10. Jän. 2027');
  await taste('Shift+ArrowRight', '4. – 10. Jän. 2027');
  await zelle(leo, SO).hover();
  await zelle(leo, SO).locator('.kal-plus').click();
  await leo.locator('dialog[open]').getByLabel('Titel').press('ArrowLeft');
  await leo.locator('dialog[open] .chip').first().press('ArrowRight');
  assert.equal(await titel(), '4. – 10. Jän. 2027');
  await leo.keyboard.press('Escape');
  await zu(leo);
  await leo.locator('.segmented >> text=Monat').click();
  // Auf anderen Seiten tun sie nichts.
  await weg(leo, '#/zugaenge');
  await leo.waitForSelector('text=Neuer Zugang');
  await leo.keyboard.press('ArrowRight');
  await weg(leo, '#/');
  await leo.waitForSelector('.kal');
  assert.equal(await titel(), 'Jänner 2027');
});

await t('Einheiten eintragen, mit Zahlen, Intensität und Beschreibung', async () => {
  await eintragen(leo, DI, { titel: 'Dauerlauf', dauer: '1:00', km: '10', int: 'locker', text: 'Ruhig bleiben.\nPuls unter 145.' });
  await eintragen(leo, MI, { sport: 'Kraft', titel: 'Rumpf', dauer: '40' });
  await eintragen(leo, SA, { sport: 'Radfahren', titel: 'Grundlage', dauer: '2h', km: '55' });
  await eintragen(leo, MO, { sport: 'Notiz', titel: 'Ruhetag' });
  assert.equal((await zelle(leo, DI).innerText()).replace(/\s+/g, ' '), '5. + Dauerlauf 1:00 h 10 km locker');
  assert.equal(await einheit(leo, 'Dauerlauf').locator('.eh-knopf').getAttribute('aria-label'), 'Dauerlauf, geplant 1:00\u00a0h · 10\u00a0km · locker, nicht gemacht');
  assert.ok(await einheit(leo, 'Grundlage').evaluate((e) => e.classList.contains('offen')));
  assert.match(await leo.locator('.kal-woche', { hasText: 'Ruhetag' }).locator('.sm-gross').innerText(), /^0:00 von 3:40\sh$/);
});

await t('Unlesbare Zahlen werden gemeldet, nicht geraten', async () => {
  await zelle(leo, SO).hover();
  await zelle(leo, SO).locator('.kal-plus').click();
  await leo.locator('dialog[open]').getByLabel('Dauer').fill('eine Stunde');
  await leo.click('dialog[open] button[type=submit]');
  await leo.waitForSelector('dialog[open] .form-error:has-text("nicht lesbar")');
  await leo.keyboard.press('Escape');
  await zu(leo);
  assert.equal(await zelle(leo, SO).locator('.eh').count(), 0);
});

await t('Bearbeiten, löschen und das Löschen zurücknehmen', async () => {
  await einheit(leo, 'Rumpf').click();
  await leo.locator('dialog[open]').getByLabel('Titel').fill('Rumpf und Beine');
  await leo.click('dialog[open] button[type=submit]');
  await einheit(leo, 'Rumpf und Beine').click();
  await leo.click('dialog[open] >> text=Löschen');
  await leo.waitForSelector('.tp-toast:has-text("gelöscht")');
  assert.equal(await einheit(leo, 'Rumpf und Beine').count(), 0);
  await leo.click('.tp-toast >> text=Rückgängig');
  await einheit(leo, 'Rumpf und Beine').waitFor();
});

await t('Ziehen verschiebt, mit Strg wird kopiert', async () => {
  await einheit(leo, 'Grundlage').dragTo(zelle(leo, SO));
  await zelle(leo, SO).locator('.eh').waitFor();
  assert.equal(await zelle(leo, SA).locator('.eh').count(), 0);
  await leo.click('.tp-toast >> text=Rückgängig');
  await zelle(leo, SA).locator('.eh').waitFor();
  await leo.keyboard.down('Control');
  await einheit(leo, 'Grundlage').dragTo(zelle(leo, SO));
  await leo.keyboard.up('Control');
  await leo.waitForSelector('.tp-toast:has-text("kopiert")');
  assert.equal(await einheit(leo, 'Grundlage').count(), 2);
  await leo.click('.tp-toast >> text=Rückgängig');
  await leo.waitForFunction(() => document.querySelectorAll('.eh').length === 4);
});

await t('Woche kopieren und in einer anderen Woche einfügen', async () => {
  await leo.locator('.kal-woche').nth(1).hover();
  await leo.locator('.kal-woche').nth(1).getByText('Kopieren').click();
  await leo.locator('.kal-woche').nth(2).hover();
  await leo.locator('.kal-woche').nth(2).getByText('Einfügen').click();
  await leo.waitForSelector('.tp-toast:has-text("4 Einheiten eingefügt")');
  assert.match(await zelle(leo, '2027-01-12').innerText(), /Dauerlauf/);
  assert.match(await zelle(leo, '2027-01-16').innerText(), /Grundlage/);
});

await t('Ein Klick auf das Symbol im Kasten kopiert die Einheit; eingefügt wird sie an beliebig vielen Tagen', async () => {
  const vorher = await leo.locator('.eh').count();
  await einheit(leo, 'Dauerlauf').first().locator('.eh-kopie').click();
  assert.equal(await leo.locator('dialog[open]').count(), 0);
  await leo.waitForSelector('.kal-gemerkt:has-text("Dauerlauf kopiert")');
  const frei = ['2027-01-21', '2027-01-22'];
  for (const tag of frei) {
    await zelle(leo, tag).locator('.einfuegen').click();
    await zelle(leo, tag).locator('.eh').waitFor();
    assert.match((await zelle(leo, tag).innerText()).replace(/\s+/g, ' '), /Dauerlauf 1:00 h 10 km locker/);
  }
  await leo.click('.tp-toast >> text=Rückgängig');
  await leo.waitForFunction((t) => !document.querySelector(`[data-tag="${t}"] .eh`), frei[1]);
  await leo.keyboard.press('Escape');
  await leo.waitForSelector('.einfuegen', { state: 'detached' });
  assert.equal(await leo.locator('.kal-gemerkt').count(), 0);
  await einheit(leo, 'Dauerlauf').nth(2).click();
  assert.match(await leo.locator('dialog[open]').getByLabel('Beschreibung').inputValue(), /Puls unter 145/);
  await leo.click('dialog[open] >> text=Löschen');
  await leo.waitForFunction((n) => document.querySelectorAll('.eh').length === n, vorher);
});

await t('Ohne Netz: nichts bleibt halb stehen, und das Getippte geht nicht verloren', async () => {
  netz = false;
  await einheit(leo, 'Grundlage').first().dragTo(zelle(leo, SO));
  await leo.waitForSelector('.tp-toast.fehler:has-text("Keine Verbindung")');
  assert.equal(await zelle(leo, SO).locator('.eh').count(), 0);
  assert.equal(await zelle(leo, SA).locator('.eh').count(), 1);
  await zelle(leo, SO).hover();
  await zelle(leo, SO).locator('.kal-plus').click();
  const d = leo.locator('dialog[open]');
  await d.locator('.chip', { hasText: 'Laufen' }).click();
  await d.getByLabel('Titel').fill('Langer Lauf');
  await d.getByLabel('Dauer').fill('90');
  await d.getByLabel('Distanz').fill('16');
  await d.locator('button[type=submit]').click();
  await d.locator('.form-error:has-text("Keine Verbindung")').waitFor();
  assert.equal(await zelle(leo, SO).locator('.eh').count(), 0);
  netz = true;
  await d.locator('button[type=submit]').click();
  await zu(leo);
  assert.equal(await einheit(leo, 'Langer Lauf').count(), 1);
});

console.log('\n— Ansehen und hochladen (Athlet) —');

await t('Falsches Passwort wird abgelehnt, das richtige führt zum Kalender', async () => {
  maxCtx = await geraet();
  max = await oeffne(maxCtx);
  await anmelden(max, 'max', 'falsches-passwort');
  await max.waitForSelector('.form-error:has-text("Nutzername oder Passwort falsch")');
  await anmelden(max, 'max', PW.Max);
  await max.waitForSelector('.kal');
  assert.equal(await max.locator('.kal .eh').count(), 9);
});

await t('Der Athlet sieht den Plan, kann ihn aber nicht ändern und keine Zugänge verwalten', async () => {
  assert.equal(await max.locator('.kal-plus, .eh-kopie').count(), 0);
  assert.equal(await max.locator('.eh[draggable=true]').count(), 0);
  assert.equal(await max.locator('#athlet').isVisible(), false);
  assert.equal(await max.locator('.tabs a', { hasText: 'Zugänge' }).isVisible(), false);
  await weg(max, '#/zugaenge');
  await max.waitForSelector('.kal');
  await einheit(max, 'Dauerlauf').first().click();
  const d = max.locator('dialog[open]');
  assert.match(await d.innerText(), /Ruhig bleiben\.\nPuls unter 145\./);
  assert.equal(await d.locator('input, textarea').count(), 0);
  await d.locator('text=Schließen').click();
});

const LAUF = aktivitaet({ art: 'run', start: `${DI}T07:10`, min: 57, km: 9.8, hf: 146, runden: 4, gewackel: 0.1 });

await t('Hochladen: FIT und Garmin-ZIP werden übernommen und mit dem Plan verknüpft', async () => {
  const r = await hochladen(max, datei('lauf.fit', LAUF),
    datei('garmin.zip', zip([['123_ACTIVITY.fit', aktivitaet({ art: 'strength', start: `${MI}T18:30`, min: 24, saetze: [{ wdh: 10, kg: 50, uebung: 28 }] })]])),
    datei('spaziergang.fit', aktivitaet({ art: 'hike', start: `${DO}T08:00`, min: 50, km: 4, hf: 95 })),
    datei('notiz.txt', Buffer.from('hallo')));
  assert.equal(r.text, '3 Aktivitäten übernommen, 2 mit dem Plan verknüpft.');
  assert.deepEqual(r.zeilen, ['Morgenlauf Di, 5. Jän. · 57 min · 9,8 km → Dauerlauf', 'Krafttraining am Abend Mi, 6. Jän. · 24 min → Rumpf und Beine',
    'Wanderung am Morgen Do, 7. Jän. · 50 min · 4 km nicht geplant', '– notiz.txt kein bekanntes Format (FIT, TCX, GPX oder ZIP)']);
  assert.equal((await zelle(max, DI).innerText()).replace(/\s+/g, ' '), '5. Dauerlauf 1:00 h 10 km locker Ist 57 min 9,8 km ✓');
  assert.match((await zelle(max, MI).innerText()).replace(/\s+/g, ' '), /40 min Ist 24 min −40 % ✓$/);
  assert.ok(await zelle(max, DO).locator('.ak').isVisible());
});

await t('Dieselbe Aktivität ein zweites Mal wird nicht doppelt übernommen', async () => {
  const r = await hochladen(max, datei('nochmal.fit', LAUF), datei('fast.fit', aktivitaet({ art: 'run', start: `${DI}T07:12`, min: 54, km: 9.5 })));
  assert.equal(r.text, 'Nichts Neues dabei.');
  assert.match(r.zeilen[0], /ist schon da/);
  assert.match(r.zeilen[1], /überschneidet sich mit „Morgenlauf“/);
});

await t('GPX und TCX: Name, Sportart, Distanz und Tempo kommen aus der Datei', async () => {
  const p = (i) => ({ zeit: new Date(Date.parse(`${SO}T08:00:00Z`) + i * 4000).toISOString(), lat: (47 + i * 0.0001).toFixed(5) });
  const gpx = `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:x="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Runde &amp; Kaffee</name><type>running</type><trkseg>${
    Array.from({ length: 1300 }, (_, i) => `<trkpt lat="${p(i).lat}" lon="15.4"><ele>${400 + (i % 300) / 10}</ele><time>${p(i).zeit}</time><extensions><x:TrackPointExtension><x:hr>141</x:hr></x:TrackPointExtension></extensions></trkpt>`).join('')}</trkseg></trk></gpx>`;
  const t0 = Date.parse(`${SA}T09:00:00Z`);
  const tcx = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Biking"><Id>${new Date(t0).toISOString()}</Id><Lap StartTime="${new Date(t0).toISOString()}"><TotalTimeSeconds>6900</TotalTimeSeconds><DistanceMeters>52000</DistanceMeters><Calories>1100</Calories><Track>${
    Array.from({ length: 1381 }, (_, i) => `<Trackpoint><Time>${new Date(t0 + i * 5000).toISOString()}</Time><DistanceMeters>${(52000 * i) / 1380}</DistanceMeters><HeartRateBpm><Value>133</Value></HeartRateBpm></Trackpoint>`).join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
  const r = await hochladen(max, datei('strava.gpx', Buffer.from(gpx)), datei('polar.tcx', Buffer.from(tcx)),
    datei('route.gpx', Buffer.from('<gpx><trk><trkseg><trkpt lat="1" lon="2"/><trkpt lat="1" lon="3"/></trkseg></trk></gpx>')));
  assert.equal(r.text, '2 Aktivitäten übernommen, alle mit dem Plan verknüpft.');
  assert.match(r.zeilen[0], /^Runde & Kaffee So, 10\. Jän\. · 1:27 h · 14,4 km → Langer Lauf$/);
  assert.match(r.zeilen[1], /^Morgenradfahrt Sa, 9\. Jän\. · 1:55 h · 52 km → Grundlage$/);
  assert.match(r.zeilen[2], /ohne Zeitangaben/);
});

await t('Die Seite der Aktivität zeigt Kennzahlen, Verlauf und das geplante Training', async () => {
  await weg(max, '#/aktivitaeten');
  await max.locator('table >> text=Morgenlauf').click();
  await max.waitForSelector('.chart-svg svg');
  const text = await max.locator('#view').innerText();
  for (const s of ['9,80 km', 'Dauerlauf', 'Puls unter 145.', 'Ist 57 min · 9,8 km', 'Herzfrequenzzonen', 'Intervall-Pace']) assert.ok(text.replace(/\u00a0/g, ' ').includes(s), s);
});

console.log('\n— Verknüpfung von Hand —');

await t('Lösen, anders verknüpfen, wieder automatisch', async () => {
  const wahl = max.getByLabel('Verknüpfung');
  assert.equal(await wahl.inputValue(), 'auto');
  await wahl.selectOption('keine');
  await max.waitForSelector('text=Bewusst mit keiner Einheit verknüpft.');
  await weg(max, '#/');
  await max.waitForSelector('.kal');
  assert.ok(await einheit(max, 'Dauerlauf').first().evaluate((e) => e.classList.contains('verpasst')));
  // Umgekehrt von der Einheit aus: die Wanderung zählt als Krafttraining.
  await einheit(max, 'Rumpf und Beine').first().click();
  await max.locator('dialog[open]').getByText('Lösen').click();
  await max.waitForSelector('dialog[open] >> text=Abhaken');
  const wanderung = await max.locator('dialog[open] option', { hasText: 'Wanderung' }).getAttribute('value');
  await max.getByLabel('Aktivität verknüpfen').selectOption(wanderung);
  await max.waitForSelector('dialog[open] .act-row:has-text("Wanderung")');
  await max.click('dialog[open] >> text=Schließen');
  assert.match((await zelle(max, MI).innerText()).replace(/\s+/g, ' '), /Ist 50 min 4 km am Do \+25 %/);
  assert.equal(await zelle(max, DO).locator('.ak').count(), 0);
  // Zurück auf automatisch.
  for (const name of ['Morgenlauf', 'Wanderung am Morgen', 'Krafttraining am Abend']) {
    await weg(max, '#/aktivitaeten');
    await max.locator(`table >> text=${name}`).click();
    await max.getByLabel('Verknüpfung').selectOption('auto');
    await max.waitForFunction(() => document.querySelector('.tp-wahl select').value === 'auto');
  }
  await weg(max, '#/');
  await max.waitForSelector('.kal');
  assert.match((await zelle(max, DI).innerText()).replace(/\s+/g, ' '), /Ist 57 min 9,8 km ✓/);
  assert.match((await zelle(max, MI).innerText()).replace(/\s+/g, ' '), /Ist 24 min −40 %/);
});

await t('Der Trainer sieht das beim Zurückkommen, ohne neu zu laden', async () => {
  await leo.clock.setFixedTime(new Date(JETZT.getTime() + 60000));
  await leo.evaluate(() => window.dispatchEvent(new Event('focus')));
  await leo.waitForSelector('.eh.gut:has-text("Dauerlauf")');
  // Umgekehrt: verschiebt er die Einheit um zwei Tage, passt die Aktivität nicht mehr.
  await einheit(leo, 'Dauerlauf').first().dragTo(zelle(leo, DO));
  await zelle(leo, DO).locator('.eh').waitFor();
  assert.ok(await zelle(leo, DI).locator('.ak').isVisible());
  await leo.click('.tp-toast >> text=Rückgängig');
  await zelle(leo, DI).locator('.eh.gut').waitFor();
});

await t('Auch eine Aktivität ohne Plan lässt sich kopieren: daraus wird eine Einheit mit ihren Werten', async () => {
  await zelle(leo, DO).locator('.ak-rahmen .eh-kopie').click();
  assert.match(leo.url(), /#\/$|ne\/$/);                                              // nicht die Seite der Aktivität
  await zelle(leo, '2027-01-28').locator('.einfuegen').click();
  const neu = zelle(leo, '2027-01-28').locator('.eh');
  await neu.waitFor();
  assert.equal((await neu.innerText()).replace(/\s+/g, ' '), 'Wanderung am Morgen 50 min 4 km');
  await leo.click('.kal-gemerkt >> text=Fertig');
  await leo.click('.tp-toast >> text=Rückgängig');
  await leo.waitForFunction(() => !document.querySelector('[data-tag="2027-01-28"] .eh'));
});

console.log('\n— Abhaken und Kraftübungen —');

/** Übung im offenen Fenster eintragen: [[Wdh., kg], …] */
async function uebung(d, name, saetze) {
  await d.getByText('+ Übung').click();
  const u = d.locator('.ue').last();
  await u.getByLabel('Name der Übung').fill(name);
  for (const [i, [wdh, kg]] of saetze.entries()) {
    if (i) await u.getByText('+ Satz').click();
    await u.getByLabel(`Satz ${i + 1}, Wiederholungen`).fill(wdh);
    await u.getByLabel(`Satz ${i + 1}, Gewicht in kg`).fill(kg);
  }
}
const glatt = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();
const FR = '2027-01-08';

await t('Der Trainer plant Übungen mit Sätzen, Wiederholungen und Gewicht', async () => {
  await zelle(leo, FR).hover();
  await zelle(leo, FR).locator('.kal-plus').click();
  const d = leo.locator('dialog[open]');
  await d.locator('.chip', { hasText: 'Laufen' }).click();
  assert.equal(await d.getByText('+ Übung').isVisible(), false);
  await d.locator('.chip', { hasText: 'Kraft' }).click();
  await d.getByLabel('Titel').fill('Kraftblock');
  await d.getByLabel('Dauer').fill('45');
  await uebung(d, 'Kniebeuge', [['10', '60'], ['10', '60'], ['10', '60']]);
  await uebung(d, 'Klimmzug', [['acht', '']]);
  await d.locator('button[type=submit]').click();
  await d.locator('.form-error:has-text("Klimmzug, Satz 1: „acht“ ist keine ganze Zahl")').waitFor();
  await d.locator('.ue').last().getByLabel('Satz 1, Wiederholungen').fill('8');
  await uebung(d, 'Wird gelöscht', [['1', '1']]);
  await d.locator('.ue').last().getByLabel('Übung entfernen').click();
  await d.locator('button[type=submit]').click();
  await zu(leo);
  assert.match(await glatt(einheit(leo, 'Kraftblock')), /45 min 2 Übungen/);
  // Beim Bearbeiten steht alles wieder da, auch beim Kopieren geht nichts verloren.
  await einheit(leo, 'Kraftblock').click();
  assert.equal(await d.locator('.ue').count(), 2);
  assert.equal(await d.locator('.ue').first().locator('.ue-satz').count(), 3);
  await leo.keyboard.press('Escape');
});

await t('Abhaken im Kalender: ein Klick, zählt zur Woche, und noch einer nimmt es zurück', async () => {
  await max.evaluate(() => window.dispatchEvent(new Event('focus')));
  await weg(max, '#/');
  await max.reload();
  await max.waitForSelector('.eh:has-text("Kraftblock")');
  assert.equal(await einheit(max, 'Kraftblock').locator('.eh-haken').count(), 0);      // erst morgen dran
  await max.clock.setFixedTime(new Date(JETZT.getTime() + 2 * 86400000));
  await max.reload();
  const k = einheit(max, 'Kraftblock');
  await k.waitFor();
  assert.ok(await k.evaluate((e) => e.classList.contains('verpasst')));
  const summe = () => glatt(max.locator('.kal-woche', { hasText: 'Kraftblock' }).locator('.sm-gross'));
  const vorher = await summe();
  await k.locator('.eh-haken').click();
  await max.waitForSelector('.eh.gut:has-text("Kraftblock")');
  assert.equal(await max.locator('dialog[open]').count(), 0);
  const min = (s) => { const [a, b] = s.split(' ')[0].split(':'); return +a * 60 + +b; };
  assert.equal(min(await summe()) - min(vorher), 45);
  await k.locator('.eh-haken').click();
  await max.waitForSelector('.eh.verpasst:has-text("Kraftblock")');
  await max.click('.tp-toast >> text=Rückgängig');
  await max.waitForSelector('.eh.gut:has-text("Kraftblock")');
});

await t('Der Athlet trägt ein, was er wirklich gemacht hat; der Trainer sieht geplant und gemacht', async () => {
  await einheit(max, 'Kraftblock').click();
  const d = max.locator('dialog[open]').first();
  assert.match(await glatt(d.locator('.tp-uebungen')), /Übung geplant Kniebeuge 3 × 10 mit 60 kg Klimmzug 1 × 8$/);
  await d.getByText('Ändern', { exact: true }).click();
  const p = max.locator('dialog[open]').last();
  await p.getByLabel('Dauer').fill('50');
  const u = p.locator('.ue').first();
  await u.getByLabel('Satz 3, Wiederholungen').fill('8');
  await u.getByLabel('Satz 3, Gewicht in kg').fill('62,5');
  await uebung(p, 'Plank', [['45', '']]);
  await p.locator('.ue').last().getByLabel('Wiederholungen oder Sekunden').selectOption('s');
  await p.locator('button[type=submit]').click();
  await max.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1);
  assert.match(await glatt(d.locator('.tp-uebungen')),
    /geplant gemacht Kniebeuge 3 × 10 mit 60 kg 2 × 10 mit 60 kg, 1 × 8 mit 62,5 kg Klimmzug 1 × 8 1 × 8 Plank – 1 × 45 s$/);
  assert.match(await glatt(d), /Von Hand abgehakt: 50 min/);
  await d.getByText('Schließen').click();
  await max.reload();
  assert.match(await glatt(einheit(max, 'Kraftblock')), /Ist 50 min ✓$/);
  await leo.clock.setFixedTime(new Date(JETZT.getTime() + 120000));
  await leo.evaluate(() => window.dispatchEvent(new Event('focus')));
  await leo.waitForSelector('.eh.gut:has-text("Kraftblock")');
  await einheit(leo, 'Kraftblock').click();
  assert.match(await glatt(leo.locator('dialog[open] .tp-uebungen')), /62,5 kg/);
  await leo.keyboard.press('Escape');
});

await t('Kommt später eine Aufzeichnung dazu, gilt sie; die Übungen bleiben', async () => {
  const r = await hochladen(max, datei('kraft.fit', aktivitaet({ art: 'strength', start: `${FR}T18:00`, min: 41, saetze: [{ wdh: 10, kg: 60, uebung: 28 }] })),
    datei('kraft2.fit', aktivitaet({ art: 'strength', start: `${SA}T18:00`, min: 20, saetze: [{ wdh: 10, kg: 60, uebung: 28 }] })));
  assert.match(r.zeilen[0], /→ Kraftblock$/);
  assert.match(await glatt(einheit(max, 'Kraftblock')), /Ist 41 min ✓$/);
  await weg(max, `#/a/${FR.replaceAll('-', '')}T180000`);
  assert.match(await glatt(max.locator('#view .tp-uebungen')), /Plank – 1 × 45 s/);
  // Ungeplantes Krafttraining: die Übungen hängen an der Aktivität.
  await weg(max, `#/a/${SA.replaceAll('-', '')}T180000`);
  await max.getByText('Eintragen', { exact: true }).click();
  const p = max.locator('dialog[open]');
  await p.getByLabel('Name der Übung').fill('Dips');
  await p.getByLabel('Satz 1, Wiederholungen').fill('12');
  await p.getByLabel('Satz 1, Wiederholungen').press('Enter');
  await max.keyboard.type('5');
  await p.locator('button[type=submit]').click();
  await zu(max);
  assert.match(await glatt(max.locator('#view .tp-uebungen')), /Dips 1 × 12 mit 5 kg$/);
  await max.click('text=Aktivität löschen');
  await max.click('dialog[open] .btn.gefahr');
  await max.waitForSelector('table');
  await max.clock.setFixedTime(JETZT);
  await weg(max, '#/');
});

console.log('\n— Auswertungen und Trennung —');

await t('Übersicht, Fitness und Bestleistungen laufen mit diesen Daten', async () => {
  await weg(max, '#/uebersicht');
  await max.waitForSelector('text=Wochenvolumen');
  await weg(max, '#/fitness');
  await max.waitForSelector('text=Performance Management');
  await weg(max, '#/bestleistungen');
  await max.locator('.view-head .segmented >> text=Laufen').click();
  await max.waitForSelector('td:has-text("5 km")');
});

await t('Schwellenwerte eintragen ändert die Belastung und bleibt nach dem Neuladen', async () => {
  await weg(max, '#/fitness');
  await max.click('text=Eintragen');
  await max.getByLabel('Schwellenpace').fill('4:30');
  await max.getByLabel('FTP').fill('achtzig');
  await max.click('dialog[open] button[type=submit]');
  await max.waitForSelector('.form-error:has-text("kein brauchbarer Wert")');
  await max.getByLabel('FTP').fill('250');
  await max.click('dialog[open] button[type=submit]');
  await zu(max);
  await max.reload();
  await max.waitForSelector('tr:has-text("FTP (Rad)"):has-text("250 W"):has-text("ab ")');
  assert.match(await max.locator('tr', { hasText: 'Schwellenpace' }).innerText(), /4:30/);
});

await t('Bestleistungen gehören dem Athleten und berühren die von /training nicht', async () => {
  await weg(max, '#/bestleistungen');
  await max.locator('.view-head .segmented >> text=Laufen').click();
  await max.getByPlaceholder('z. B. Parkrun 5 km').fill('Stadtlauf');
  await max.click('text=+ Anlegen');
  await max.getByLabel('Leistung').fill('21:30');
  await max.click('.rk-form >> text=Speichern');
  await max.waitForSelector('.rk-best:has-text("21:30")');
  assert.equal(await max.evaluate(() => localStorage.getItem('training.rekorde')), null);
  assert.equal(await max.locator('.sync-badge').count(), 0);
  await max.reload();
  await max.locator('.view-head .segmented >> text=Laufen').click();
  await max.waitForSelector('.rk-best:has-text("21:30")');
});

await t('Eva sieht nichts von Max; der Trainer wechselt zwischen beiden', async () => {
  const eva = await oeffne(await geraet());
  await anmelden(eva, 'Eva', PW.Eva);
  await eva.waitForSelector('.kal');
  assert.equal(await eva.locator('.eh, .ak').count(), 0);
  await weg(eva, '#/fitness');
  await eva.waitForSelector('text=Noch keine Aktivitäten');
  await leo.selectOption('#athlet', { label: 'Eva' });
  await leo.waitForFunction(() => !document.querySelector('.eh'));
  // Die vorhin kopierte Woche lässt sich auch hier einfügen.
  await leo.locator('.kal-woche').nth(1).hover();
  await leo.locator('.kal-woche').nth(1).getByText('Einfügen').click();
  await leo.waitForSelector('.eh:has-text("Dauerlauf")');
  await leo.selectOption('#athlet', { label: 'Max' });
  await leo.waitForSelector('.eh.gut');
  await eva.reload();
  await eva.goto(SEITE);
  await eva.waitForSelector('.eh:has-text("Dauerlauf")');
  await eva.context().close();
});

await t('Aktivität löschen', async () => {
  await weg(max, '#/aktivitaeten');
  await max.locator('table >> text=Wanderung am Morgen').click();
  await max.click('text=Aktivität löschen');
  await max.click('dialog[open] .btn.gefahr');
  await max.waitForSelector('.tp-toast:has-text("gelöscht")');
  await max.waitForSelector('table');
  assert.equal(await max.locator('table >> text=Wanderung').count(), 0);
});

console.log('\n— Automatisch hochladen —');

let adresse;
const wirf = async (inhalt) => (await S.fetch(new Request(adresse, { method: 'POST', body: inhalt }))).json();
const melde = (mehr = '') => S.fetch(new Request(adresse + mehr));
const spaeter = (() => { let n = 10; return async (p) => { n += 1; await p.clock.setFixedTime(new Date(JETZT.getTime() + n * 60000)); await p.evaluate(() => window.dispatchEvent(new Event('focus'))); }; })();
const automatik = async (p, weg_) => {
  await p.locator('.btn.hochladen').click();
  await p.click('.tp-auto >> text=Einrichten');
  if (weg_) await p.locator('.tp-automatik .segmented button', { hasText: weg_ }).click();
  return p.locator('.tp-automatik');
};
const LAUF_FRUEH = { name: 'Outdoor Run', start: `${DO}T06:00`, min: 30, km: 5, hf: 139 };

await t('Garmin: das Programm enthält die Adresse des Athleten und sonst nichts Persönliches', async () => {
  await weg(max, '#/');
  const d = await automatik(max, 'Garmin Connect');
  const [ladung] = await Promise.all([max.waitForEvent('download'), d.getByText('Programm herunterladen').click()]);
  assert.equal(ladung.suggestedFilename(), 'garmin-abgleich.cmd');
  const text = await readFile(await ladung.path(), 'utf8');
  [, adresse] = /\$Adresse = '([^']+)'/.exec(text);
  assert.match(adresse, /^https:\/\/server\.test\/tp\/eingang\/[A-Za-z0-9_-]{43}$/);
  assert.ok(text.includes('\r\n') && !text.includes('{{'));
  await d.getByText('noch nichts angekommen').waitFor();
  await d.locator('.segmented button', { hasText: 'Andere' }).click();
  assert.equal(await d.getByLabel('Adresse').inputValue(), adresse);                 // dieselbe für alle Wege
});

await t('Apple Health: was die App schickt, erscheint bei offenem Fenster von selbst im Kalender', async () => {
  const d = max.locator('.tp-automatik');
  assert.deepEqual(await wirf(lieferung(training({ name: 'Outdoor Run', start: `${DI}T07:10`, min: 57, km: 9.8 }), training(LAUF_FRUEH))), { ok: true, neu: true });
  await max.waitForSelector('.tp-toast:has-text("Automatisch übernommen: „Morgenlauf“")');
  await d.getByText('Zuletzt angekommen').waitFor();
  await d.getByText('Schließen').click();
  await zelle(max, DO).locator('.ak').waitFor();
  assert.equal((await zelle(max, DO).locator('.ak').innerText()).replace(/\s+/g, ' '), 'Morgenlauf 30 min 5 km');
  assert.equal(await zelle(max, DI).locator('.ak').count(), 0);                        // der Lauf vom Dienstag war schon da
  await zelle(max, DO).locator('.ak').click();
  await max.waitForSelector('.chart-svg svg');
  assert.match((await max.locator('#view').innerText()).replace(/\s+/g, ' '), /5,00 km/);
});

await t('Gelöschtes kommt nicht wieder, Neues schon; der Trainer bekommt es genauso', async () => {
  await max.click('text=Aktivität löschen');
  await max.click('dialog[open] .btn.gefahr');
  await max.waitForSelector('.tp-toast:has-text("gelöscht")');
  await wirf(lieferung(training(LAUF_FRUEH), training({ name: 'Pool Swim', start: `${DO}T10:00`, min: 40, km: 1.5, route: false, location: 'Pool' })));
  await wirf(aktivitaet({ art: 'ride', start: `${DO}T11:00`, min: 45, km: 20, hf: 130 }));
  await spaeter(leo);
  await leo.waitForSelector('.tp-toast:has-text("2 Aktivitäten automatisch übernommen")');
  assert.deepEqual((await zelle(leo, DO).locator('.ak .eh-titel').allInnerTexts()).sort(), ['Mittagsradfahrt', 'Schwimmen am Morgen']);
  await weg(max, '#/');
  await spaeter(max);
  await zelle(max, DO).locator('.ak').nth(1).waitFor();
  assert.equal(await zelle(max, DO).locator('.ak').count(), 2);
});

await t('Unlesbares wird gemeldet und lässt sich ansehen oder verwerfen', async () => {
  await wirf('kein Training '.repeat(100));
  await spaeter(max);
  await max.click('.tp-toast.fehler:has-text("nicht lesbar: kein bekanntes Format") >> text=Ansehen');
  const d = max.locator('.tp-automatik');
  const [ladung] = await Promise.all([max.waitForEvent('download'), d.getByText('Herunterladen', { exact: true }).click()]);
  assert.match(await readFile(await ladung.path(), 'utf8'), /^kein Training/);
  await d.getByText('Verwerfen').click();
  await d.getByText('Nicht lesbar').waitFor({ state: 'detached' });
  await d.getByText('Schließen').click();
});

await t('Läuft der Garmin-Schlüssel ab, steht es im Kalender, bis es behoben ist', async () => {
  await melde('?hinweis=schluessel');
  await spaeter(leo);
  await leo.waitForSelector('.kal-hinweis:has-text("der Schlüssel von Max ist abgelaufen")');
  await spaeter(max);
  await max.locator('.kal-hinweis').getByText('Was tun?').click();
  await max.locator('.tp-automatik').getByText('Neuen Garmin-Schlüssel eintragen').waitFor();
  await max.locator('.tp-automatik').getByText('Schließen').click();
  await melde();
  for (const p of [leo, max]) { await spaeter(p); await p.waitForSelector('.kal-hinweis', { state: 'detached' }); }
});

await t('Abschalten: die Adresse gilt nicht mehr, Übernommenes bleibt', async () => {
  const d = await automatik(max);
  await d.getByText('Adresse wechseln oder abschalten').click();
  await d.getByText('Abschalten', { exact: true }).click();
  await max.click('dialog[open] .btn.primary:has-text("Abschalten")');
  await d.getByText('Einmal einrichten').waitFor();
  assert.equal((await melde()).status, 404);
  await d.getByText('Schließen').click();
  assert.equal(await zelle(max, DO).locator('.ak').count(), 2);
});

console.log('\n— Anmeldung —');

await t('„Angemeldet bleiben“ übersteht das Neuladen, ohne Haken nicht', async () => {
  await max.goto(SEITE);
  await max.reload();
  await max.waitForSelector('.kal');
  const ctx = await geraet();
  const p = await oeffne(ctx);
  await anmelden(p, 'max', PW.Max, false);
  await p.waitForSelector('.kal');
  await p.reload();
  await p.waitForSelector('input[name=username]');
  await ctx.close();
});

await t('Server nicht erreichbar beim Start: Hinweis und neuer Versuch, keine Abmeldung', async () => {
  netz = false;
  await max.reload();
  await max.waitForSelector('text=Keine Verbindung zum Server');
  netz = true;
  await max.click('text=Noch einmal versuchen');
  await max.waitForSelector('.kal');
});

await t('Neues Passwort durch den Trainer meldet den Athleten ab; die Daten bleiben', async () => {
  await weg(leo, '#/zugaenge');
  await leo.locator('tr', { hasText: 'Max' }).getByText('Neues Passwort').click();
  const neu = await leo.locator('dialog[open]').getByLabel('Passwort', { exact: true }).inputValue();
  await leo.click('dialog[open] >> text=Passwort setzen');
  await leo.waitForSelector('.tp-weiter');
  await leo.click('dialog[open] >> text=Fertig');
  await max.reload();
  await max.waitForSelector('.form-error:has-text("abgelaufen")');
  await anmelden(max, 'max', neu);
  await max.waitForSelector('.eh.gut:has-text("Dauerlauf")');
});

await t('Eigenes Passwort des Trainers ändern', async () => {
  await leo.click('text=Eigenes Passwort ändern');
  await leo.getByLabel('Bisheriges Passwort').fill('falsch');
  await leo.getByLabel('Neues Passwort', { exact: true }).fill('neues-trainer-pw');
  await leo.getByLabel('Neues Passwort wiederholen').fill('neues-trainer-pw');
  await leo.click('dialog[open] button[type=submit]');
  await leo.waitForSelector('.form-error:has-text("bisherige Passwort stimmt nicht")');
  await leo.getByLabel('Bisheriges Passwort').fill('trainer-passwort');
  await leo.click('dialog[open] button[type=submit]');
  await leo.waitForSelector('.tp-toast:has-text("Passwort geändert")');
  const ctx = await geraet();
  const p = await oeffne(ctx);
  await anmelden(p, 'leo', 'neues-trainer-pw');
  await p.waitForSelector('.kal');
  await p.selectOption('#athlet', { label: 'Max' });
  await p.waitForSelector('.eh.gut:has-text("Dauerlauf")');
  await ctx.close();
});

await t('Zugang löschen', async () => {
  await leo.locator('tr', { hasText: 'Eva' }).getByText('Löschen').click();
  await leo.click('dialog[open] >> text=Endgültig löschen');
  await leo.waitForFunction(() => !/Eva/.test(document.querySelector('table').innerText));
  assert.deepEqual(await leo.locator('#athlet option').allInnerTexts(), ['Max']);
});

await t('Abmelden löscht die Anmeldung auf diesem Gerät', async () => {
  await max.click('#btn-abmelden');
  await max.waitForSelector('input[name=username]');
  await max.reload();
  await max.waitForSelector('input[name=username]');
  const rest = await max.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open('trainingsplaene');
    r.onsuccess = () => { const q = r.result.transaction('sitzung').objectStore('sitzung').count(); q.onsuccess = () => ok(q.result); };
  }));
  assert.equal(rest, 0);
});

console.log('\n— Handy und Adresse —');

await t('Am Handy passt jede Seite in die Breite, und „+“ ist sichtbar', async () => {
  const ctx = await geraet({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const p = await oeffne(ctx);
  await anmelden(p, 'leo', 'neues-trainer-pw');
  await p.waitForSelector('.kal.woche');                    // am Handy zuerst die Woche
  const breite = () => p.evaluate(() => document.documentElement.scrollWidth);
  assert.equal(await breite(), 360);
  assert.ok(Number(await p.locator('.kal-plus').first().evaluate((e) => getComputedStyle(e).opacity)) > 0.5);
  await p.locator('.eh').first().tap();
  const d = await p.locator('dialog[open]').evaluate((e) => [e.scrollWidth, e.clientWidth]);
  assert.ok(d[0] <= d[1], `Dialog ${d}`);
  await p.keyboard.press('Escape');
  await einheit(p, 'Kraftblock').locator('.eh-knopf').tap();
  await p.locator('dialog[open]').getByText('Übungen ändern').tap();
  assert.equal(await p.locator('dialog[open]').count(), 2);
  const f = await p.locator('dialog[open]').last().evaluate((e) => [e.scrollWidth, e.clientWidth]);
  assert.ok(f[0] <= f[1], `Übungen ${f}`);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.locator('.btn.hochladen').tap();
  assert.equal(await p.locator('#tp-datei').getAttribute('accept'), null);
  await p.locator('.tp-auto').getByText('Einrichten').tap();
  for (const w of ['Garmin Connect', 'Apple Health', 'Andere']) {
    await p.locator('.tp-automatik .segmented button', { hasText: w }).tap();
    const m = await p.locator('dialog[open]').evaluate((e) => [e.scrollWidth, e.clientWidth]);
    assert.ok(m[0] <= m[1], `Automatisch, ${w} ${m}`);
  }
  await p.keyboard.press('Escape');
  await p.locator('.eh-kopie').first().tap();
  assert.equal(await breite(), 360);
  await p.locator('.kal-gemerkt').getByText('Fertig').tap();
  await p.locator('.segmented >> text=Monat').tap();
  assert.equal(await breite(), 360);
  for (const w of ['uebersicht', 'aktivitaeten', 'fitness', 'bestleistungen', 'zugaenge', `a/${DI.replace(/-/g, '')}T071000`]) {
    await weg(p, `#/${w}`);
    await p.waitForTimeout(250);
    assert.equal(await breite(), 360, w);
  }
  await p.locator('#fuss-abmelden').tap();
  await p.waitForSelector('input[name=username]');
  await ctx.close();
});

await t('/trainingsplaene (ohne Umlaut) führt zur selben Seite', async () => {
  const ctx = await geraet();
  const p = await ctx.newPage();
  await p.goto(`${BASIS}/trainingsplaene/`);
  await p.waitForURL(SEITE + '**');
  await p.waitForSelector('input[name=username]');
  await ctx.close();
});

await t('Keine Fehler in der Konsole', () => assert.deepEqual(fehler, []));

await browser.close();
statisch.close();
fertig();
