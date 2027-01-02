// aufbereitung.mjs — FIT lesen und Kennzahlen bilden.
//
// Zuerst gegen von Hand Nachgerechnetes, dann gegen das Python-Skript von
// /training (sync/fitproc.py): beide müssen aus derselben Datei dasselbe
// machen, sonst zeigen die gemeinsamen Ansichten Verschiedenes. Der Vergleich
// braucht python3 mit garmin-fit-sdk und wird sonst übersprungen.

process.env.TZ = 'Europe/Vienna';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { leseFit, KeineAktivitaet } from '../../js/fit.js';
import { aufbereiten, standardname } from '../../js/aufbereitung.js';
import { aktivitaet, fitDatei, zip } from '../_fit-schreiben.mjs';
import { aktivitaeten } from '../../js/dateien.js';
import { leseZeit, appleLink } from '../../js/apple.js';
import { besser, doppelt } from '../../js/uebernehmen.js';
import { sportart } from '../../js/gpx.js';
import { training, lieferung, zeit } from '../_apple.mjs';
import { t, fertig } from '../_pruefung.mjs';

const eine = (o) => { const r = aufbereiten(leseFit(aktivitaet(o))); assert.equal(r.length, 1); return r[0]; };
const nah = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b} ± ${tol}`);

console.log('\n— FIT lesen und aufbereiten —');

await t('Gleichmäßiger Lauf: 10 km in 50 min', () => {
  const { summ, detail } = eine({ art: 'run', start: '2027-01-05T07:30', min: 50, km: 10, hf: 150, runden: 5, kadenz: 85 });
  assert.equal(summ.id, '20270105T073000');
  assert.equal(summ.start, '2027-01-05T07:30:00');
  assert.equal(summ.tz, 60);
  assert.equal(summ.cat, 'run');
  assert.equal(summ.device, 'Forerunner 955');
  assert.equal(summ.moving, 3000);
  nah(summ.dist, 10000, 1);
  nah(summ.v_avg, 10000 / 3000, 0.002);
  assert.equal(summ.hr_avg, 150);
  assert.equal(summ.cad_avg, 170);
  nah(summ.best['1000'], 300, 0.5);
  nah(summ.best['5000'], 1500, 1);
  nah(summ.ngp, 3.333, 0.02);
  assert.deepEqual(summ.h_hr, [150, 3001]);
  assert.equal(detail.laps.length, 5);
  nah(detail.splits.length, 10, 1);
  nah(detail.splits[3].dur, 300, 1);
  assert.equal(standardname(summ), 'Morgenlauf');
});

await t('Pause in der Mitte zählt zur Gesamt-, nicht zur Bewegungszeit', () => {
  const { summ } = eine({ art: 'run', start: '2027-01-05T18:00', min: 30, km: 6, pause: 600 });
  assert.equal(summ.moving, 1800);
  assert.equal(summ.elapsed, 2400);
  nah(summ.h_hr[1], 1801, 1);
  assert.equal(standardname(summ), 'Abendlauf');
});

await t('Bergauf ist das steigungsbereinigte Tempo höher, Höhenmeter stimmen', () => {
  const { summ } = eine({ art: 'run', start: '2027-01-05T12:00', min: 30, km: 5, steigung: 0.06 });
  nah(summ.ascent, 300, 4);
  assert.ok(summ.ngp > summ.v_avg * 1.3, `${summ.ngp} zu ${summ.v_avg}`);
});

await t('Rad mit konstanter Leistung: NP = Durchschnitt', () => {
  const { summ } = eine({ art: 'ride', start: '2027-01-05T14:00', min: 90, km: 45, watt: 200, hf: 135 });
  assert.equal(summ.np, 200);
  assert.equal(summ.pw_avg, 200);
  nah(summ.work_kj, 1080, 1);
  assert.equal(summ.mm_pw[18], 200);                      // 20 min
  assert.equal(summ.mm_pw[25], null);                     // länger als die Fahrt
  nah(summ.best['20000'], 2400, 1);
});

await t('Beckenschwimmen: Bahnen, Intervalle, Bestzeiten', () => {
  const bahnen = [];
  for (let s = 0; s < 4; s += 1) {
    for (let i = 0; i < 8; i += 1) bahnen.push({ sek: 30 - s, zuege: 18 });
    bahnen.push({ sek: 20, pause: true });
  }
  const { summ, detail } = eine({ art: 'swim', start: '2027-01-05T06:10', min: 992 / 60, km: 0.8, bahnen });
  assert.equal(summ.cat, 'swim');
  assert.equal(summ.pool, 25);
  assert.equal(detail.lengths.length, 36);
  assert.equal(detail.lengths.filter((l) => !l.active).length, 4);
  assert.equal(summ.best['100'], 108);                    // vier Bahnen zu 27 s
  assert.equal(summ.best['200'], 216);
  assert.equal(standardname(summ), 'Schwimmen am Morgen');
});

await t('Krafttraining: Sätze, Wiederholungen, Volumen', () => {
  const { summ, detail } = eine({ art: 'strength', start: '2027-01-05T20:00', min: 40, saetze: [{ wdh: 8, kg: 60, uebung: 28 }, { wdh: 8, kg: 62.5, uebung: 28 }, { wdh: 10, kg: 0, uebung: 22 }] });
  assert.equal(summ.cat, 'strength');
  assert.equal(summ.sets, 3);
  assert.equal(summ.reps, 26);
  assert.equal(summ.volume_kg, 980);
  assert.deepEqual(detail.sets.map((x) => x.ex), ['squat', 'squat', 'push_up']);
});

await t('Byte-Reihenfolge und ausgedünnte Aufzeichnung ändern nichts am Ergebnis', () => {
  const a = eine({ art: 'run', start: '2027-01-05T07:30', min: 50, km: 10 }).summ;
  const b = eine({ art: 'run', start: '2027-01-05T07:30', min: 50, km: 10, bigEndian: true }).summ;
  const c = eine({ art: 'run', start: '2027-01-05T07:30', min: 50, km: 10, schritt: 5 }).summ;
  assert.deepEqual(a, b);
  for (const k of ['id', 'moving', 'elapsed', 'hr_avg']) assert.equal(c[k], a[k]);
  nah(c.best['5000'], a.best['5000'], 2);
});

await t('Sommerzeit und fremde Zeitzonen: es gilt die Uhrzeit der Uhr', () => {
  assert.equal(eine({ art: 'run', start: '2027-07-05T07:30', zone: 2, min: 30, km: 5 }).summ.id, '20270705T073000');
  assert.equal(eine({ art: 'run', start: '2027-01-05T07:30', zone: -5, min: 30, km: 5 }).summ.start, '2027-01-05T07:30:00');
});

await t('Abgeschnittene Datei: behalten, was da ist; Unbrauchbares wird benannt', () => {
  const ganz = aktivitaet({ art: 'run', start: '2027-01-05T07:30', min: 50, km: 10 });
  const r = aufbereiten(leseFit(ganz.subarray(0, Math.floor(ganz.length / 2))));
  nah(r[0].summ.dist, 5000, 200);
  assert.throws(() => leseFit(new Uint8Array(50)), KeineAktivitaet);
  assert.throws(() => leseFit(fitDatei([['file_id', { type: 5 }]])), /keine Aktivität/);
  assert.throws(() => aufbereiten(leseFit(fitDatei([['file_id', { type: 4 }]]))), /keine Aufzeichnung/);
});

await t('Triathlon: jede Disziplin für sich, Wechselzonen bleiben weg', async () => {
  const t0 = Date.parse('2027-07-04T06:00:00Z') / 1000 - 631065600;
  const teil = (ab, sport, min, km) => ['session', {
    timestamp: t0 + (ab + min) * 60, start_time: t0 + ab * 60, sport, sub_sport: 0, total_elapsed_time: min * 60, total_timer_time: min * 60, total_distance: km * 1000,
  }];
  const datei = fitDatei([['file_id', { type: 4 }], teil(0, 5, 30, 1.5), teil(30, 3, 3, 0.2), teil(33, 2, 75, 40), teil(108, 3, 2, 0.1), teil(110, 1, 50, 10),
    ['activity', { timestamp: t0 + 160 * 60, local_timestamp: t0 + 280 * 60 }]]);
  const out = [];
  for await (const r of aktivitaeten([new File([datei], 'triathlon.fit')])) out.push(r);
  assert.deepEqual(out[0].akt.map(({ summ }) => [summ.name, summ.dist, summ.multisport]),
    [['Schwimmen am Morgen', 1500, true], ['Morgenradfahrt', 40000, true], ['Morgenlauf', 10000, true]]);
});

const ausApple = async (text) => {
  const out = [];
  for await (const r of aktivitaeten([new File([text], 'lieferung')])) out.push(r);
  return out;
};

await t('Apple Health: Lauf mit Strecke, Puls, Distanz und Ortszeit', async () => {
  const [{ akt: [a] }] = await ausApple(lieferung(training({ name: 'Outdoor Run', start: '2027-01-05T07:10', min: 50, km: 9, hf: 146, mehr: { stepCadence: { qty: 172, units: 'count/min' }, elevationUp: { qty: 120, units: 'ft' } } })));
  const s = a.summ;
  assert.deepEqual([s.id, s.start, s.tz, s.cat, s.name], ['20270105T071000', '2027-01-05T07:10:00', 60, 'run', 'Morgenlauf']);
  assert.deepEqual([s.dist, s.moving, s.elapsed, s.hr_avg, s.hr_max, s.cad_avg, s.kcal, s.ascent], [9000, 3000, 3000, 146, 161, 172, 450, 37]);
  assert.equal(s.gps, true);
  assert.ok(Math.abs(s.best[5000] - 5000 / 3) < 3, `5 km: ${s.best[5000]}`);
  assert.equal(Object.values(s.h_hr).length > 0, true);
  assert.equal(a.detail.splits.length, 9);
  assert.ok(a.detail.streams.hr.every((x) => x >= 146 && x <= 147));
});

await t('Apple Health: ohne Strecke (Laufband, Kraft), Zirkel und Meilen', async () => {
  const t0 = Date.parse('2027-01-06T18:00:00+01:00') / 1000;
  const weg = Array.from({ length: 30 }, (_, i) => ({ date: zeit(t0 + i * 60), qty: 0.1, units: 'mi' }));
  const [{ akt: lauf }, { akt: kraft }, { akt: yoga }] = await ausApple(lieferung(
    training({ name: 'Indoor Run', start: '2027-01-06T18:00', min: 30, km: 4.828, route: false, location: 'Indoor', mehr: { distance: { qty: 3, units: 'mi' }, walkingAndRunningDistance: weg } }),
    training({ name: 'Traditional Strength Training', start: '2027-01-06T19:00', min: 42, location: 'Indoor', hf: 110 }),
    training({ name: 'Yoga', start: '2027-01-06T20:00', min: 20, location: 'Indoor', hf: 80, mehr: { heartRateData: [] } })));
  assert.deepEqual([lauf[0].summ.cat, lauf[0].summ.sub, lauf[0].summ.dist, lauf[0].summ.moving], ['run', 'treadmill', 4828, 1800]);
  assert.ok(Math.abs(lauf[0].summ.best[1000] - 1800 / 4.828) < 12);
  assert.deepEqual([kraft[0].summ.cat, kraft[0].summ.name, kraft[0].summ.hr_avg, kraft[0].summ.dist], ['strength', 'Krafttraining am Abend', 110, undefined]);
  assert.deepEqual([yoga[0].summ.cat, yoga[0].summ.name, yoga[0].summ.moving], ['other', 'Yoga', 1200]);
});

await t('Apple Health: leere und fremde Lieferungen werden gemeldet', async () => {
  assert.match((await ausApple(lieferung()))[0].fehler, /keine Trainings/);
  assert.match((await ausApple('{"data":{"metrics":[]}}'))[0].fehler, /keine Trainings/);
  assert.match((await ausApple('{"data":{"workouts":[{"name":"x"}]}}'))[0].fehler, /Version 2/);
  assert.match((await ausApple('{"data":'))[0].fehler, /beschädigt/);
});

await t('Apple-Zeiten: mit Versatz, AM/PM und ohne Zone', () => {
  assert.deepEqual(leseZeit('2024-02-06 07:00:00 -0800'), { t: Date.parse('2024-02-06T15:00:00Z') / 1000, versatz: -480 });
  assert.deepEqual(leseZeit('2024-02-06 7:05:09\u202fPM +0530'), { t: Date.parse('2024-02-06T13:35:09Z') / 1000, versatz: 330 });
  assert.equal(leseZeit('2024-02-06 12:00:00 AM +0000').t, Date.parse('2024-02-06T00:00:00Z') / 1000);
  assert.equal(leseZeit('gestern'), null);
});

await t('Der Link für Health Auto Export: Datenart und Format vor ihren Einstellungen, Adresse kodiert', () => {
  const l = appleLink('https://s.test/tp/eingang/a_b-c');
  assert.ok(l.startsWith('com.HealthExport://automation?url=https%3A%2F%2Fs.test%2Ftp%2Feingang%2Fa_b-c&name=Trainingsplaene&datatype=workouts&format=json&'));
  for (const x of ['includeroutes=true', 'includeworkoutmetadata=true', 'workoutsmetadatainterval=seconds', 'enabled=true', 'exportversion=v2']) assert.ok(l.includes(`&${x}`), x);
});

await t('Dieselbe Aktivität aus besserer Quelle ersetzt die ärmere, nie umgekehrt', async () => {
  const [{ akt: [arm] }, { akt: [reich] }] = await ausApple(lieferung(
    training({ name: 'Run', start: '2027-01-05T07:10', min: 50, km: 9, route: false, mehr: { heartRateData: [], heartRate: undefined } }),
    training({ name: 'Run', start: '2027-01-05T07:10', min: 50, km: 9 })));
  assert.equal(doppelt(reich.summ, [arm.summ]), arm.summ);
  assert.equal(besser(reich.summ, arm.summ), true);
  assert.equal(besser(arm.summ, reich.summ), false);
  assert.equal(besser(reich.summ, reich.summ), false);
  assert.equal(besser(reich.summ, { ...arm.summ, sets: 3 }), false);          // ginge verloren
  assert.equal(besser(reich.summ, { ...arm.summ, elapsed: 1500 }), false);    // nicht dieselbe
});

await t('Sportarten aus freien Bezeichnungen', () => {
  const s = (n) => sportart(n, [])[0];
  assert.deepEqual(['Traditional Strength Training', 'Skilanglauf', 'Outdoor Cycle', 'Radfahren (Innen)', 'Outdoor-Lauf', 'Pool Swim', 'Wandern', 'Gehen', '9', 'Pilates'].map(s),
    ['training', 'cross_country_skiing', 'cycling', 'cycling', 'running', 'swimming', 'hiking', 'walking', 'running', 'generic']);
});

await t('ZIP, gzip und mehrere Dateien auf einmal', async () => {
  const lauf = aktivitaet({ art: 'run', start: '2027-01-05T07:30', min: 50, km: 10 });
  const rad = aktivitaet({ art: 'ride', start: '2027-01-06T07:30', min: 60, km: 30 });
  const fremd = fitDatei([['file_id', { type: 32 }]]);
  const gz = new Uint8Array(await new Response(new Blob([rad]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const dateien = [
    new File([zip([['1234_ACTIVITY.fit', lauf]])], 'garmin.zip'),
    new File([zip([['a/schlaf.fit', fremd], ['a/rad.fit.gz', gz], ['a/innen.zip', zip([['lauf.fit', lauf]])], ['a/info.json', new Uint8Array(3)]])], 'alles.zip'),
    new File(['hallo'], 'notiz.txt'),
    new File([zip([['x.fit', fremd]])], 'nur-schlaf.zip'),
  ];
  const out = [];
  for await (const r of aktivitaeten(dateien)) out.push(r.fehler ? `${r.datei}: ${r.fehler}` : `${r.datei}: ${r.akt.map((a) => a.summ.name).join()}`);
  assert.deepEqual(out, ['garmin.zip: Morgenlauf', 'alles.zip: Morgenradfahrt', 'alles.zip: Morgenlauf',
    'notiz.txt: kein bekanntes Format (FIT, TCX, GPX oder ZIP)', 'nur-schlaf.zip: FIT-Datei, aber keine Aktivität']);
});

/* ---- Vergleich mit fitproc.py ---- */

const SYNC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../training/sync');
const PY = `
import sys, json
sys.path.insert(0, ${JSON.stringify(SYNC)})
sys.dont_write_bytecode = True
try:
    import fitproc
except ImportError as e:
    print(json.dumps({'fehlt': str(e)})); sys.exit()
print(json.dumps([fitproc.process(open(p, 'rb').read()) for p in sys.argv[1:]]))
`;
const FAELLE = {
  Lauf: { art: 'run', start: '2027-01-05T07:30', min: 47, km: 9.3, hf: 148, runden: 4, kadenz: 84, gewackel: 0.12, pause: 95, schritt: 1 },
  Rad: { art: 'ride', start: '2027-07-05T15:10', zone: 2, min: 130, km: 61, hf: 138, watt: 185, gewackel: 0.2, schritt: 3 },
  Becken: { art: 'swim', start: '2027-01-05T06:10', min: 14, km: 0.7, bahnen: Array.from({ length: 29 }, (_, i) => (i % 7 === 6 ? { sek: 25, pause: true } : { sek: 27 + (i % 4), zuege: 17 + (i % 3) })) },
  Kraft: { art: 'strength', start: '2027-01-05T20:00', min: 35, saetze: [{ wdh: 8, kg: 60, uebung: 28 }, { wdh: 6, kg: 80, uebung: 8 }] },
  Wandern: { art: 'hike', start: '2027-05-01T09:00', zone: 2, min: 180, km: 12, hf: 105, steigung: 0.05, gewackel: 0.1, schritt: 4 },
};
// Gerundet wird in Python auf gerade, in JavaScript auf: eine Einheit der letzten Stelle darf abweichen.
const TOLERANZ = (k) => (/^(v_|mm_v|gap|ngp)/.test(k) ? 0.0011 : /^(best|dist|dur|decoupling|d)$/.test(k) ? 0.11 : 1.0001);

function unterschiede(a, b, k, ort, aus) {
  if (a == null && b == null) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) aus.push(`${ort}: ${a.length} statt ${b.length} Werte`);
    else a.forEach((x, i) => unterschiede(x, b[i], k, `${ort}[${i}]`, aus));
  } else if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const x of new Set([...Object.keys(a), ...Object.keys(b)])) unterschiede(a[x], b[x], /^\d+$/.test(x) ? k : x, `${ort}.${x}`, aus);
  } else if (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > TOLERANZ(k) : a !== b) aus.push(`${ort}: ${JSON.stringify(a)} statt ${JSON.stringify(b)}`);
}

const ordner = mkdtempSync(path.join(tmpdir(), 'fit-'));
try {
  const pfade = Object.entries(FAELLE).map(([name, o]) => { const p = path.join(ordner, `${name}.fit`); writeFileSync(p, aktivitaet(o)); return p; });
  const r = spawnSync(process.platform === 'win32' ? 'py' : 'python3', ['-c', PY, ...pfade], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const py = r.status === 0 ? JSON.parse(r.stdout) : { fehlt: (r.stderr || String(r.error)).trim().split('\n').pop() };
  if (py.fehlt) console.log(`  --  Vergleich mit fitproc.py übersprungen (${py.fehlt})`);
  else {
    await t('Dasselbe Ergebnis wie das Python-Skript von /training', () => {
      Object.entries(FAELLE).forEach(([name, o], i) => {
        const [s, d] = py[i][0];
        const { summ, detail } = eine(o);
        // Gerätenamen schreibt die Seite aus, Privatzonen gibt es hier nicht.
        delete s.device; delete summ.device; delete d.privacy_hidden;
        const aus = [];
        unterschiede(summ, s, '', 'summ', aus);
        unterschiede(detail, d, '', 'detail', aus);
        assert.deepEqual(aus.slice(0, 8), [], name);
      });
    });
  }
} finally { rmSync(ordner, { recursive: true }); }

fertig();
