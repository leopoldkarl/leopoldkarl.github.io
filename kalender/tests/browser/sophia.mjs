// sophia.mjs — der gemeinsame Kalender /kalender-mit-sophia im Browser.
//
// Drei Browser-Kontexte stehen für drei Geräte: Leos Laptop, Leos Handy und
// Sophias Gerät. Der Server ist der echte Worker-Code mit einer D1-Attrappe
// (tests/_worker-attrappe.mjs), über page.route unter https://kalender.test
// eingehängt. Verschlüsselt und entschlüsselt wird echt im Browser.

import { chromium as holeChromium } from '../_playwright.mjs';
import { workerAttrappe } from '../_worker-attrappe.mjs';

const BASIS = process.env.KALENDER_URL || 'http://127.0.0.1:8765/kalender/index.html';
const SOPHIA = new URL('/kalender-mit-sophia/', BASIS).href;
const KALENDER = new URL('/kalender/', BASIS).href;
const SERVER = 'https://kalender.test';
const PASS_GEMEINSAM = 'zwei kalender eine woche';
const PASS_LEO = 'nur leo liest das hier';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const HEUTE = ymd(new Date());
const ev = (id, title, extra = {}) => ({
  id, title, start: `${HEUTE}T10:00`, end: `${HEUTE}T11:00`, category: 'forschung',
  allDay: false, notes: '', rrule: null, exdates: [], birthYear: null, plan: null, ...extra,
});
const LEO_STAND = {
  version: 3,
  events: [
    ev('a', 'Seminar', { category: 'privat' }),
    ev('f', 'Forschungsblock'),                       // Kategorie Forschung: bleibt draußen
    ev('w', 'Stadtlauf', { category: 'cat-w1' }),      // selbst angelegte Kategorie „Wettkampf"
    ev('b', 'Anna', { allDay: true, start: HEUTE, end: HEUTE, category: 'geburtstag', birthYear: 1990 }),
  ],
  tasks: [{ id: 't1', date: HEUTE, title: 'Leos Aufgabe', done: false, order: 0 }],
  categories: [
    { id: 'forschung', name: 'Forschung', color: '#0ea5a4' },
    { id: 'privat', name: 'Privat', color: '#db2777' },
    { id: 'geburtstag', name: 'Geburtstage', color: '#9333ea' },
    { id: 'cat-w1', name: 'Wettkampf', color: '#f59e0b' },
  ],
  journal: {},
};

const W = workerAttrappe();
const chromium = await holeChromium();
const browser = await chromium.launch();

async function geraet(seed) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
  ctx.setDefaultTimeout(15000);
  await ctx.route(`${SERVER}/**`, async (route) => {
    const r = route.request();
    const res = await W.fetch(new Request(r.url(), {
      method: r.method(), headers: r.headers(),
      body: ['GET', 'HEAD', 'OPTIONS'].includes(r.method()) ? undefined : r.postData(),
    }));
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  });
  if (seed) {
    await ctx.addInitScript((s) => {
      if (!localStorage.getItem('kalender.v1')) localStorage.setItem('kalender.v1', s);
    }, JSON.stringify(seed));
  }
  return ctx;
}

const errors = [];
async function seite(ctx, url) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  p.on('console', (m) => {
    // 401 ist in einer Prüfung gewollt (Sophias Token an Leos Block).
    if (m.type() === 'error' && !/fonts\.g|ERR_TUNNEL|net::ERR|status of 401/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await p.goto(url, { waitUntil: 'networkidle' });
  await p.waitForTimeout(300);
  return p;
}

const titel = (p) => p.evaluate(async () => {
  const { store } = await import('/kalender/js/app.js');
  return store.state.events.map((e) => e.title).sort();
});
const warteBis = async (p, fn, arg, ms = 12000) => {
  const t0 = Date.now();
  for (;;) {
    if (await p.evaluate(fn, arg)) return true;
    if (Date.now() - t0 > ms) return false;
    await p.waitForTimeout(200);
  }
};
async function einrichten(p, { token, pass, uebernahme = false }) {
  await p.evaluate(() => document.querySelector('#btn-sync').click());
  await p.waitForSelector('#sync-dialog[open]');
  await p.fill('#sync-url', SERVER);
  await p.fill('#sync-token', token);
  await p.fill('#sync-pass', pass);
  await p.fill('#sync-pass2', pass);
  if (uebernahme) await p.check('#sync-import');
  await p.click('#sync-save');
  await p.waitForFunction(() => !document.querySelector('#sync-dialog').open, null, { timeout: 20000 });
}
/**
 * Warten, bis auf einem Gerät ein Termin den erwarteten Stand hat — und
 * dabei immer wieder beim Server nachsehen lassen (Klick auf die Anzeige).
 * Nicht auf „irgendeine neue Version" warten: dazwischen können andere
 * Uploads liegen (Einrichten, Übernahme), die die Änderung noch nicht tragen.
 */
async function kommtAn(p, pruefe, ms = 15000) {
  const t0 = Date.now();
  for (;;) {
    const ok = await p.evaluate(async (src) => {
      const { store } = await import('/kalender/js/app.js');
      // eslint-disable-next-line no-new-func
      return store.state.events.some(new Function('e', `return ${src};`));
    }, pruefe);
    if (ok) return true;
    if (Date.now() - t0 > ms) return false;
    await p.evaluate(() => document.querySelector('#btn-sync-badge').click());
    await p.waitForTimeout(700);
  }
}
const serverVersion = (raum) => (W.env.DB.rows.get(raum) || { version: 0 }).version;

const checks = [];
const check = async (name, fn) => {
  try { const v = await fn(); checks.push([name, v === true ? 'ok' : `FEHLER: ${v}`]); }
  catch (e) { checks.push([name, `FEHLER: ${e.message.split('\n')[0]}`]); }
};

/* ---- Leos Laptop ---- */
const laptop = await geraet(LEO_STAND);
const lS = await seite(laptop, SOPHIA);

await check('Gemeinsamer Kalender: nur K, Name statt Reiter, keine Aufgaben-Leiste', async () => {
  const r = await lS.evaluate(() => ({
    title: document.title,
    nav: document.querySelectorAll('nav.pages, [data-page]').length,
    name: getComputedStyle(document.querySelector('.modus-name')).display,
    tasks: getComputedStyle(document.querySelector('#panel-tasks')).display,
    k: !document.querySelector('#viewport').hidden,
  }));
  return (r.title === 'Kalender Sophia & Leo' && r.nav === 0 && r.name !== 'none' && r.tasks === 'none' && r.k)
    ? true : JSON.stringify(r);
});

await check('Kein Weg zu einer anderen Seite: Ziffern, Strg+A, Adresse mit #aufgaben', async () => {
  const sichtbar = () => lS.evaluate(() => [...document.querySelectorAll('main.page')].filter((m) => !m.hidden).map((m) => m.dataset.pageid).join());
  const gesehen = [];
  for (const k of ['1', '2', '3', '4', '5', '6', '8', 'Control+a', 'Control+Shift+A']) {
    await lS.locator('body').press(k);
    await lS.waitForTimeout(120);
    gesehen.push(await sichtbar());
  }
  await lS.evaluate(() => { location.hash = 'aufgaben'; });
  await lS.waitForTimeout(250);
  gesehen.push(await sichtbar());
  await lS.evaluate(() => { location.hash = 'tagebuch'; });
  await lS.waitForTimeout(250);
  gesehen.push(await sichtbar());
  return gesehen.every((x) => x === 'kalender') ? true : gesehen.join(' | ');
});

await check('Module und Stylesheet kommen mit Fingerabdruck (kein veraltetes app.js aus dem Cache)', async () => {
  const urls = await lS.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name)
    .filter((u) => /\/kalender\/(js\/[a-z]+\.js|kalender\.css)/.test(u)));
  const ohne = urls.filter((u) => !/\?v=[0-9a-f]{10}$/.test(u));
  return (urls.length >= 10 && !ohne.length) ? true : `ohne Fingerabdruck: ${ohne.join(', ')} (von ${urls.length})`;
});

await check('Ohne eingeschaltete Übernahme: leer, Leos Termine bleiben draußen', async () => {
  const t = await titel(lS);
  return t.length === 0 ? true : t.join(', ');
});

await check('Leo richtet ein und schaltet die Übernahme ein: Privat und Wettkampf da, Forschung und Geburtstag nicht', async () => {
  await einrichten(lS, { token: 'leo-token', pass: PASS_GEMEINSAM, uebernahme: true });
  const ok = await warteBis(lS, async () => {
    const { store } = await import('/kalender/js/app.js');
    return store.state.events.some((e) => e.title === 'Seminar');
  });
  await lS.waitForTimeout(300);
  const t = await titel(lS);
  return (ok && t.join() === 'Seminar,Stadtlauf') ? true : t.join(', ');
});

await check('Die Kopie steht im Kalender (Wochenansicht)', async () => {
  await lS.locator('body').press('w');
  await lS.waitForTimeout(300);
  const n = await lS.locator('#viewport .block', { hasText: 'Seminar' }).count();
  return n >= 1 ? true : 'nicht in der Wochenansicht';
});

await check('Der gemeinsame Block liegt verschlüsselt auf dem Server', async () => {
  const ok = await warteBis(lS, () => true, null, 10).then(async () => {
    const t0 = Date.now();
    while (!serverVersion('sophia') && Date.now() - t0 < 8000) await lS.waitForTimeout(200);
    return serverVersion('sophia') > 0;
  });
  const roh = W.env.DB.rows.get('sophia')?.blob || '';
  return (ok && !roh.includes('Seminar')) ? true : `Version ${serverVersion('sophia')}, Klartext sichtbar: ${roh.includes('Seminar')}`;
});

await check('Leos eigener Kalender bleibt unberührt (eigener Speicher, eigener Abgleich)', async () => {
  const r = await lS.evaluate(() => ({
    leo: JSON.parse(localStorage.getItem('kalender.v1')),
    kalSync: localStorage.getItem('kalender.sync'),
    sophiaSync: !!localStorage.getItem('sophia.sync'),
  }));
  const quelle = r.leo.events.some((e) => 'quelle' in e);
  return (r.leo.events.length === 4 && !quelle && r.kalSync === null && r.sophiaSync && !serverVersion('default'))
    ? true : JSON.stringify({ n: r.leo.events.length, quelle, kalSync: r.kalSync, sophiaSync: r.sophiaSync });
});

/* ---- Sophias Gerät ---- */
const sophia = await geraet(null);
const sS = await seite(sophia, SOPHIA);

await check('Sophia richtet mit ihrem Token ein und sieht Leos Termin', async () => {
  await einrichten(sS, { token: 'sophia-token', pass: PASS_GEMEINSAM });
  const t = await titel(sS);
  const imp = await sS.evaluate(() => localStorage.getItem('sophia.import'));
  return (t.join() === 'Seminar,Stadtlauf' && imp !== 'an') ? true : `${t.join(', ')}, Übernahme: ${imp}`;
});

await check('Sophia trägt etwas ein; es kommt bei Leo an', async () => {
  await sS.evaluate(async (tag) => {
    const { store } = await import('/kalender/js/app.js');
    store.addEvent({ title: 'Kino', start: `${tag}T20:00`, end: `${tag}T22:00`, category: 'privat' });
  }, HEUTE);
  const ok = await kommtAn(lS, "e.title === 'Kino'");
  return ok ? true : `bei Leo: ${(await titel(lS)).join(', ')}`;
});

await check('Sophias Token öffnet Leos eigenen Block nicht', async () => {
  const s = await sS.evaluate(async (url) => (await fetch(`${url}/state`, { headers: { Authorization: 'Bearer sophia-token' } })).status, SERVER);
  return s === 401 ? true : `Status ${s}`;
});

/* ---- Leo ändert in /kalender ---- */
const lK = await seite(laptop, KALENDER);

await check('/kalender selbst: alle Reiter, kein Name, Aufgaben-Leiste da', async () => {
  const r = await lK.evaluate(() => ({
    reiter: document.querySelectorAll('nav.pages button').length,
    nav: getComputedStyle(document.querySelector('nav.pages')).display,
    name: getComputedStyle(document.querySelector('.modus-name')).display,
  }));
  return (r.reiter === 8 && r.nav !== 'none' && r.name === 'none') ? true : JSON.stringify(r);
});

await check('Änderung in /kalender (anderer Tab) erreicht die Kopie und dann Sophia', async () => {
  await lK.evaluate(async () => {
    const { store } = await import('/kalender/js/app.js');
    store.updateEvent('a', { title: 'Seminar (verlegt)', start: store.state.events.find((e) => e.id === 'a').start.slice(0, 11) + '14:00', end: store.state.events.find((e) => e.id === 'a').start.slice(0, 11) + '15:00' });
    await store.flush();
  });
  const beiLeo = await warteBis(lS, async () => {
    const { store } = await import('/kalender/js/app.js');
    return store.state.events.some((e) => e.title === 'Seminar (verlegt)');
  });
  const beiSophia = await kommtAn(sS, "e.title === 'Seminar (verlegt)'");
  return (beiLeo && beiSophia) ? true : `Leo: ${beiLeo}, Sophia: ${(await titel(sS)).join(', ')}`;
});

await check('Bearbeitung durch Sophia bleibt, solange Leo den Termin nicht ändert', async () => {
  await sS.evaluate(async () => {
    const { store } = await import('/kalender/js/app.js');
    store.updateEvent('leo-a', { notes: 'Ich komme mit' });
  });
  if (!await kommtAn(lS, "e.notes === 'Ich komme mit'")) return 'Notiz kam bei Leo nicht an';
  // Ein weiterer Übernahmelauf bei Leo darf die Notiz nicht zurücksetzen.
  await lS.evaluate(() => window.dispatchEvent(new Event('focus')));
  await lS.waitForTimeout(1500);
  const n = await lS.evaluate(async () => {
    const { store } = await import('/kalender/js/app.js');
    return store.state.events.find((e) => e.id === 'leo-a')?.notes;
  });
  return n === 'Ich komme mit' ? true : `Notiz: "${n}"`;
});

/* ---- Leos Handy: neuerer Stand nur auf dem Server ---- */

await check('Leos neuester Stand kommt vom Server, auch wenn der Laptop ihn lokal nicht hat', async () => {
  // Laptop: eigenen Abgleich einrichten (lädt Leos Stand hoch).
  await einrichten(lK, { token: 'leo-token', pass: PASS_LEO });
  const t0 = Date.now();
  while (!serverVersion('default') && Date.now() - t0 < 8000) await lK.waitForTimeout(200);
  await lK.close();
  // Handy: eigener Kontext, holt Leos Stand, ändert einen Termin.
  const handy = await geraet(null);
  const hK = await seite(handy, KALENDER);
  await einrichten(hK, { token: 'leo-token', pass: PASS_LEO });
  await hK.evaluate(async () => {
    const { store } = await import('/kalender/js/app.js');
    store.updateEvent('a', { title: 'Seminar (vom Handy)' });
  });
  // Warten, bis die Änderung wirklich auf dem Server liegt (nicht nur
  // irgendeine neue Version): den Block mit Leos Schlüssel lesen.
  const angekommen = await warteBis(hK, async (server) => {
    const S = await import('/kalender/js/sync.js');
    const K = await import('/kalender/js/keystore.js');
    const r = await S.leseStand({ url: server, token: 'leo-token' }, await K.loadKey('main'));
    return r.state && r.state.events.some((e) => e.title === 'Seminar (vom Handy)');
  }, SERVER);
  const lese = await hK.evaluate(async (server) => {
    try {
      const S = await import('/kalender/js/sync.js');
      const K = await import('/kalender/js/keystore.js');
      const key = await K.loadKey('main');
      const r = await S.leseStand({ url: server, token: 'leo-token' }, key);
      return { v: r.version, titel: r.state && r.state.events.map((e) => e.title), key: !!key };
    } catch (e) { return { fehler: String(e) }; }
  }, SERVER);
  const diag = await hK.evaluate(async () => {
    const { store } = await import('/kalender/js/app.js');
    return { meta: localStorage.getItem('kalender.syncmeta'), titel: store.state.events.map((e) => e.title),
      konflikte: Object.keys(localStorage).filter((k) => k.includes('conflict')), badge: document.querySelector('#btn-sync-badge').dataset.state,
      badgeTitle: document.querySelector('#btn-sync-badge').title };
  });
  await handy.close();
  if (!angekommen) return `Änderung des Handys kam nicht auf dem Server an: ${JSON.stringify(lese)} ${JSON.stringify(diag)}, Server v${serverVersion('default')}`;
  // Laptop, nur der gemeinsame Kalender offen: dessen /kalender-Speicher ist alt.
  await lS.evaluate(() => window.dispatchEvent(new Event('focus')));
  const ok = await warteBis(lS, async () => {
    const { store } = await import('/kalender/js/app.js');
    return store.state.events.some((e) => e.title === 'Seminar (vom Handy)');
  });
  const lokal = await lS.evaluate(() => JSON.parse(localStorage.getItem('kalender.v1')).events.find((e) => e.id === 'a').title);
  const info = await lS.evaluate(async () => (await import('/kalender/js/app.js')).uebernahmeInfo());
  return (ok && lokal !== 'Seminar (vom Handy)') ? true : `übernommen: ${ok}, lokal: ${lokal}, Meldung: ${info}`;
});

await check('In /kalender nach „Forschung" verschoben: verschwindet aus dem gemeinsamen Kalender', async () => {
  const lK2 = await seite(laptop, KALENDER);
  await lK2.evaluate(async () => {
    const { store } = await import('/kalender/js/app.js');
    store.updateEvent('w', { category: 'forschung' });
    await store.flush();
  });
  await lS.evaluate(() => window.dispatchEvent(new Event('focus')));
  const weg = await warteBis(lS, async () => {
    const { store } = await import('/kalender/js/app.js');
    return !store.state.events.some((e) => e.title === 'Stadtlauf');
  });
  await lK2.close();
  return weg ? true : (await titel(lS)).join(', ');
});

await check('Im gemeinsamen Kalender gelöscht: kommt nicht wieder, solange /kalender unverändert', async () => {
  await lS.evaluate(async () => {
    const { store } = await import('/kalender/js/app.js');
    store.deleteEvent('leo-a');
  });
  await lS.waitForTimeout(300);
  await lS.evaluate(() => window.dispatchEvent(new Event('focus')));
  await lS.waitForTimeout(2500);
  const t = await titel(lS);
  return !t.some((x) => x.startsWith('Seminar')) ? true : t.join(', ');
});

console.log('\nFunktionsprüfungen (Kalender Sophia & Leo):');
for (const [n, r] of checks) console.log(`  ${r === 'ok' ? 'ok ' : '‼  '} ${n}${r === 'ok' ? '' : ' — ' + r}`);
if (errors.length) { errors.forEach((e) => console.log('  ‼ ' + e)); process.exitCode = 1; }
if (checks.some(([, r]) => r !== 'ok')) process.exitCode = 1;
await browser.close();
