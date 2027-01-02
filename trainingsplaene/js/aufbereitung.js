// aufbereitung.js — aus gelesenen Dateien werden Aktivitäten.
//
// Gegenstück zu /training/sync/fitproc.py und metrics.py: dieselben Kennzahlen
// in denselben Feldern, damit die Ansichten von /training sie unverändert
// zeigen können (tests/unit/aufbereitung.mjs vergleicht beide Seiten). Je
// Aktivität entsteht ein Paar { summ, detail }; beide enthalten nur Größen, die
// nicht von Schwellenwerten abhängen — TSS, IF und Zonen rechnet model.js.
//
// Zwei Zeitachsen: „elapsed“ sind Sekunden seit dem Start mit Pausen (für die
// Anzeige), „moving“ ist ein 1-Hz-Raster ohne Pausen (Lücken > 12 s), auf dem
// Mean-Max, NP, NGP, Bestzeiten und Histogramme entstehen.

import { KeineAktivitaet } from './fit.js';

const LUECKE = 12;
const MAX_PUNKTE = 4000;

const DAUERN = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 420,
  600, 900, 1200, 1800, 2700, 3600, 5400, 7200, 10800, 14400, 18000];
const DISTANZEN = {
  run: [400, 1000, 1609, 3000, 5000, 10000, 15000, 21097, 30000, 42195],
  ride: [5000, 10000, 20000, 40000, 50000, 100000, 160934],
  swim: [100, 200, 400, 800, 1000, 1500, 1900, 3800],
};

export function kategorie(sport, sub) {
  if (sport === 'running') return 'run';
  if (sport === 'cycling' || sport === 'e_biking') return 'ride';
  if (sport === 'swimming') return 'swim';
  if (['strength_training', 'cardio_training', 'hiit'].includes(sub) || sport === 'hiit') return 'strength';
  if (sport === 'training' && ['', 'generic', 'all'].includes(sub || '')) return 'strength';
  return 'other';
}

/* ------------------------------------------------------------------ */
/* Kleinkram                                                           */
/* ------------------------------------------------------------------ */

const zahl = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const erste = (m, ...namen) => { for (const n of namen) { const v = zahl(m[n]); if (v != null) return v; } return null; };
const rund = (v, n = 1) => (v == null ? null : Number(v.toFixed(n)));
const ganz = (v) => (v == null ? null : Math.round(v));
const gibt = (v) => v != null;

function mittel(xs) {
  let s = 0; let n = 0;
  for (const x of xs) if (x != null) { s += x; n += 1; }
  return n ? s / n : null;
}
function groesstes(xs) {
  let m = null;
  for (const x of xs) if (x != null && (m == null || x > m)) m = x;
  return m;
}

function haversine(la1, lo1, la2, lo2) {
  const g = Math.PI / 180;
  const a = Math.sin(((la2 - la1) * g) / 2) ** 2
    + Math.cos(la1 * g) * Math.cos(la2 * g) * Math.sin(((lo2 - lo1) * g) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/* ------------------------------------------------------------------ */
/* Kennzahlen auf 1-Hz-Reihen (metrics.py)                             */
/* ------------------------------------------------------------------ */

function aufgefuellt(xs) {
  const out = new Array(xs.length);
  let letzter = null;
  for (let i = 0; i < xs.length; i += 1) { if (xs[i] != null) letzter = xs[i]; out[i] = letzter; }
  const i0 = out.findIndex(gibt);
  if (i0 < 0) return [];
  out.fill(out[i0], 0, i0);
  return out;
}

/** Bester gleitender Mittelwert je Fensterlänge. */
function meanMax(xs, { luecken = false } = {}) {
  const v = luecken ? aufgefuellt(xs) : xs;
  const n = v.length;
  const cs = new Float64Array(n + 1);
  for (let i = 0; i < n; i += 1) cs[i + 1] = cs[i] + (v[i] ?? 0);
  return DAUERN.map((d) => {
    if (d > n) return null;
    let best = -Infinity;
    for (let i = 0; i + d <= n; i += 1) { const s = cs[i + d] - cs[i]; if (s > best) best = s; }
    return best / d;
  });
}

/** (Mittel der 4. Potenz des gleitenden 30-s-Mittels)^(1/4): NP bzw. NGP. */
function normalisiert(xs, fenster = 30) {
  const n = xs.length;
  if (!n) return null;
  if (n < fenster) return xs.reduce((a, b) => a + b, 0) / n;
  let s = 0;
  for (let i = 0; i < fenster; i += 1) s += xs[i];
  let acc = (s / fenster) ** 4;
  for (let i = fenster; i < n; i += 1) {
    s += xs[i] - xs[i - fenster];
    acc += (Math.max(s, 0) / fenster) ** 4;
  }
  return (acc / (n - fenster + 1)) ** 0.25;
}

/** Sekunden je Klasse [k·breite, (k+1)·breite): [k0, c_k0, c_k0+1, …]. */
function histogramm(xs, breite) {
  const c = new Map();
  for (const x of xs) {
    if (x == null || x < 0) continue;
    const k = Math.floor(x / breite + 1e-9);
    c.set(k, (c.get(k) || 0) + 1);
  }
  if (!c.size) return null;
  const k0 = Math.min(...c.keys()); const k1 = Math.max(...c.keys());
  return [k0, ...Array.from({ length: k1 - k0 + 1 }, (_, i) => c.get(k0 + i) || 0)];
}

/** Kürzeste Zeit (Bewegungszeit, s) je Zieldistanz (m). */
function bestzeiten(dist, ziele) {
  const d = [];
  let m = null;
  for (const x of dist) { if (x != null) m = m == null ? x : Math.max(m, x); if (m != null) d.push(m); }
  const n = d.length;
  const out = {};
  for (const L of ziele) {
    if (!n || d[n - 1] - d[0] < L) continue;
    let best = Infinity;
    let j = 0;
    for (let i = 0; i < n; i += 1) {
      if (j < i) j = i;
      while (j < n && d[j] - d[i] < L) j += 1;
      if (j === n) break;
      // innerhalb der letzten Sekunde linear interpolieren
      const vor = j > i ? d[j - 1] - d[i] : 0;
      const schritt = j > i ? d[j] - d[j - 1] : d[j] - d[i];
      const teil = schritt > 0 ? (L - vor) / schritt : 1;
      best = Math.min(best, j > i ? j - 1 - i + teil : teil);
    }
    if (best < Infinity) out[L] = rund(best, 1);
  }
  return out;
}

/** Abnahme von Output/HF von der ersten zur zweiten Hälfte, in Prozent. */
function entkopplung(output, hf) {
  const paare = [];
  for (let i = 0; i < Math.min(output.length, hf.length); i += 1) if (hf[i] > 0 && output[i] != null) paare.push([output[i], hf[i]]);
  if (paare.length < 600) return null;
  const halb = Math.floor(paare.length / 2);
  const ef = (ps) => ps.reduce((a, p) => a + p[0], 0) / ps.reduce((a, p) => a + p[1], 0);
  const e1 = ef(paare.slice(0, halb)); const e2 = ef(paare.slice(halb));
  return e1 > 0 ? ((e1 - e2) / e1) * 100 : null;
}

/** Energiekosten des Laufens nach Steigung (Minetti u. a. 2002). */
function minetti(s) {
  const i = Math.max(-0.45, Math.min(0.45, s));
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
}

function steigungsbereinigt(v, dist, hoehe) {
  const n = dist.length;
  const a = hoehe ? aufgefuellt(hoehe) : [];
  const d = aufgefuellt(dist);
  const c0 = minetti(0);
  return v.map((x, k) => {
    if (x == null) return null;
    if (!a.length || !d.length) return x;
    const lo = Math.max(0, k - 10); const hi = Math.min(n - 1, k + 10);
    const dd = d[hi] - d[lo];
    return dd > 10 ? (x * minetti((a[hi] - a[lo]) / dd)) / c0 : x;
  });
}

/** Auf- und Abstieg mit 2 m Hysterese gegen Rauschen. */
function hoehenmeter(hoehen) {
  let auf = 0; let ab = 0; let ref = null;
  for (const a of hoehen) {
    if (a == null) continue;
    if (ref == null) ref = a;
    else if (a - ref >= 2) { auf += a - ref; ref = a; }
    else if (ref - a >= 2) { ab += ref - a; ref = a; }
  }
  return [auf, ab];
}

/** Abschnitte gleicher Distanz auf der Bewegungszeit-Achse. */
function abschnitte(dist, hf, hoehe, gap, laenge) {
  const d = aufgefuellt(dist);
  if (!d.length) return [];
  const teil = (i0, i1, m) => {
    const h = mittel(hf.slice(i0, i1));
    const g = gap ? mittel(gap.slice(i0, i1)) : null;
    const [auf, ab] = hoehe ? hoehenmeter(hoehe.slice(i0, i1 + 1)) : [0, 0];
    return { dist: rund(m, 1), dur: i1 - i0, hr: ganz(h), up: Math.round(auf), down: Math.round(ab), gap: rund(g, 3) };
  };
  const out = [];
  let i0 = 0;
  let ziel = d[0] + laenge;
  for (let i = 1; i < d.length; i += 1) {
    while (d[i] >= ziel) { out.push(teil(i0, i, laenge)); i0 = i; ziel += laenge; }
  }
  const rest = d[d.length - 1] - (ziel - laenge);
  if (rest > laenge * 0.05 && d.length - 1 > i0) out.push(teil(i0, d.length - 1, rest));
  return out;
}

/* ------------------------------------------------------------------ */
/* Messpunkte                                                          */
/* ------------------------------------------------------------------ */

const KANAELE = ['lat', 'lon', 'dist', 'v', 'alt', 'hr', 'pw', 'cad', 'temp'];

function messpunkte(records) {
  const out = [];
  for (const r of records) {
    if (r.timestamp == null) continue;
    let lat = zahl(r.lat); let lon = zahl(r.lon);
    if (lat == null || lon == null || (lat === 0 && lon === 0)) { lat = null; lon = null; }
    const cad = zahl(r.cadence);
    out.push({
      ts: r.timestamp, lat, lon,
      dist: zahl(r.distance),
      v: erste(r, 'speed', 'enhanced_speed'),
      alt: erste(r, 'altitude', 'enhanced_altitude'),
      hr: zahl(r.heart_rate),
      pw: zahl(r.power),
      cad: cad == null ? null : cad + (zahl(r.fractional_cadence) || 0),
      temp: zahl(r.temperature),
    });
  }
  out.sort((a, b) => a.ts - b.ts);
  // Gleiche Sekunde mehrfach: zusammenfassen, der letzte Wert gilt.
  const eindeutig = [];
  for (const r of out) {
    const vor = eindeutig[eindeutig.length - 1];
    if (vor && Math.trunc(vor.ts) === Math.trunc(r.ts)) {
      for (const k of ['ts', ...KANAELE]) if (r[k] != null) vor[k] = r[k];
    } else eindeutig.push(r);
  }
  return eindeutig;
}

/** Fehlt die Distanz, aus dem GPS bestimmen; sonst nur Lücken schließen. */
function distanzFuellen(recs) {
  if (recs.some((r) => r.dist != null)) {
    let letzte = null;
    for (const r of recs) { if (r.dist == null) r.dist = letzte; else letzte = r.dist; }
    return;
  }
  let d = 0; let vor = null;
  for (const r of recs) {
    if (r.lat != null) {
      if (vor) d += haversine(vor.lat, vor.lon, r.lat, r.lon);
      vor = r;
    }
    r.dist = vor ? d : null;
  }
}

/** 1-Hz-Reihen ohne Pausen; kurze Lücken interpoliert, Leistung gehalten. */
function raster(recs) {
  const keys = ['hr', 'v', 'dist', 'alt'];
  const out = { hr: [], v: [], dist: [], alt: [], pw: [] };
  let vor = null; let t0 = null;
  for (const r of recs) {
    const t = Math.round(r.ts);
    if (t0 != null && t <= t0) continue;
    const neu = t0 == null || t - t0 > LUECKE;
    const schritte = neu ? 1 : t - t0;
    for (let s = 1; s < schritte; s += 1) {
      const f = s / schritte;
      for (const k of keys) out[k].push(vor[k] == null || r[k] == null ? vor[k] : vor[k] + (r[k] - vor[k]) * f);
      out.pw.push(vor.pw);
    }
    for (const k of keys) out[k].push(r[k]);
    out.pw.push(r.pw);
    vor = r; t0 = t;
  }
  return out;
}

/** Verlauf für die Diagramme, auf höchstens MAX_PUNKTE ausgedünnt. */
function verlauf(recs, start) {
  const schritt = Math.max(1, Math.ceil(recs.length / MAX_PUNKTE));
  const c = { t: [], d: [], hr: [], pw: [], v: [], alt: [], cad: [], temp: [], lat: [], lon: [] };
  for (let i = 0; i < recs.length; i += schritt) {
    const teil = recs.slice(i, i + schritt);
    const mitte = teil[Math.floor(teil.length / 2)];
    const schnitt = (k, f = 1) => { const m = mittel(teil.map((x) => x[k])); return m == null ? null : Math.round(m * f); };
    c.t.push(Math.round(mitte.ts - start));
    c.d.push(rund(mitte.dist, 1));
    c.hr.push(schnitt('hr'));
    c.pw.push(schnitt('pw'));
    c.v.push(schnitt('v', 100));                          // cm/s
    c.alt.push(schnitt('alt', 10));                       // dm
    c.cad.push(schnitt('cad'));
    c.temp.push(schnitt('temp'));
    c.lat.push(mitte.lat == null ? null : Math.round(mitte.lat * 1e5));
    c.lon.push(mitte.lon == null ? null : Math.round(mitte.lon * 1e5));
  }
  return Object.fromEntries(Object.entries(c).filter(([k, v]) => k === 't' || v.some(gibt)));
}

/* ------------------------------------------------------------------ */
/* Aktivitäten                                                         */
/* ------------------------------------------------------------------ */

/** Abstand zur Weltzeit in Minuten: laut Datei, sonst laut diesem Gerät. */
function zeitzone(msgs, start) {
  for (const a of msgs.activity || []) {
    if (a.timestamp == null || a.local_timestamp == null) continue;
    const min = Math.round((a.local_timestamp - a.timestamp) / 900) * 15;
    if (Math.abs(min) <= 14 * 60) return min;
  }
  return -new Date(start * 1000).getTimezoneOffset();
}

/**
 * @param {object} msgs  aus fit.js bzw. gpx.js
 * @returns {{summ: object, detail: object}[]}  je Session eine (Mehrsport: mehrere)
 */
export function aufbereiten(msgs) {
  const alle = messpunkte(msgs.record || []);
  let sessions = (msgs.session || []).filter((s) => s.start_time != null).map((s) => ({ ...s }));
  if (!sessions.length) {
    if (!alle.length) throw new KeineAktivitaet('enthält keine Aufzeichnung');
    const sp = msgs.sport?.[0] || {};
    sessions = [{ start_time: alle[0].ts, timestamp: alle[alle.length - 1].ts, sport: sp.sport, sub_sport: sp.sub_sport }];
  }
  sessions.sort((a, b) => a.start_time - b.start_time);
  return sessions.map((s, i) => {
    const von = s.start_time;
    const bis = s.total_elapsed_time ? von + s.total_elapsed_time : (s.timestamp ?? von);
    const naechste = sessions[i + 1]?.start_time ?? Infinity;
    const drin = (t) => t != null && t >= von - 1 && t <= bis + 1;
    return session(s, {
      recs: alle.filter((r) => drin(r.ts) && r.ts < naechste).map((r) => ({ ...r })),
      laps: (msgs.lap || []).filter((l) => drin(l.start_time)),
      bahnen: (msgs.length || []).filter((l) => drin(l.start_time)),
      saetze: (msgs.set || []).filter((x) => drin(x.start_time ?? x.timestamp)),
    }, { tz: zeitzone(msgs, von), geraet: msgs.geraet, mehrsport: sessions.length > 1, name: msgs.name });
  });
}

function session(s, { recs, laps, bahnen, saetze }, { tz, geraet, mehrsport, name }) {
  const start = s.start_time;
  const sport = typeof s.sport === 'string' ? s.sport : 'generic';
  const sub = typeof s.sub_sport === 'string' ? s.sub_sport : null;
  const cat = kategorie(sport, sub);

  distanzFuellen(recs);
  const hat = Object.fromEntries(KANAELE.map((k) => [k, recs.some((r) => r[k] != null)]));
  const g = raster(recs);
  const bewegt = g.hr.length;
  if (!hat.v && hat.dist) g.v = g.dist.map((d, i) => (i && d != null && g.dist[i - 1] != null ? d - g.dist[i - 1] : null));
  const hoehe = hat.alt ? g.alt : null;

  const elapsed = zahl(s.total_elapsed_time) || (recs.length ? recs[recs.length - 1].ts - start : 0);
  const timer = zahl(s.total_timer_time) || bewegt || elapsed;
  let dist = zahl(s.total_distance);
  if (dist != null && dist / Math.max(timer || 1, 1) > 100) dist = null;      // Überlauf, kommt bei Wechselzonen vor
  if (dist == null) dist = groesstes(g.dist);

  let auf = zahl(s.total_ascent); let ab = zahl(s.total_descent);
  if (auf == null && hat.alt) [auf, ab] = hoehenmeter(recs.map((r) => r.alt));

  const lokal = new Date((Math.trunc(start) + tz * 60) * 1000).toISOString().slice(0, 19);
  const id = lokal.replace(/[-:]/g, '');

  const summ = {
    id, ts: Math.trunc(start), start: lokal, tz, cat, sport, sub, device: geraet || null, name: name || null,
    elapsed: ganz(elapsed), moving: ganz(timer), dist: rund(dist, 1), ascent: ganz(auf), descent: ganz(ab),
    hr_avg: ganz(zahl(s.avg_heart_rate)) || ganz(mittel(g.hr)), hr_max: ganz(zahl(s.max_heart_rate)) || ganz(groesstes(g.hr)),
    pw_avg: ganz(zahl(s.avg_power)) || ganz(mittel(g.pw)), pw_max: ganz(zahl(s.max_power)) || ganz(groesstes(g.pw)),
    v_avg: rund(erste(s, 'enhanced_avg_speed', 'avg_speed') || (dist && timer ? dist / timer : null), 3),
    v_max: rund(erste(s, 'enhanced_max_speed', 'max_speed') || groesstes(g.v), 3),
    cad_avg: ganz(zahl(s.avg_cadence)), kcal: ganz(zahl(s.total_calories)),
    te_aer: rund(zahl(s.total_training_effect), 1), te_ana: rund(zahl(s.total_anaerobic_training_effect), 1),
    gps: hat.lat, multisport: mehrsport,
  };
  // Die Uhr zählt die Schritte eines Beins.
  if (cat === 'run' && summ.cad_avg != null) summ.cad_avg = Math.round((summ.cad_avg + (zahl(s.avg_fractional_cadence) || 0)) * 2);

  if (hat.pw) {
    const p = g.pw.map((x) => x ?? 0);
    summ.np = ganz(normalisiert(p));
    summ.mm_pw = meanMax(p).map(ganz);
    summ.h_pw = histogramm(g.pw, 10);
    if (cat === 'ride' || cat === 'run') summ.work_kj = ganz(p.reduce((a, b) => a + b, 0) / 1000);
  }
  if (hat.hr) {
    summ.mm_hr = meanMax(g.hr, { luecken: true }).map(ganz);
    summ.h_hr = histogramm(g.hr, 1);
  }
  if (cat !== 'strength' && g.v.some(gibt)) {
    summ.mm_v = meanMax(g.v).map((x) => rund(x, 3));
    summ.h_v = histogramm(g.v, 0.1);
  }
  let gap = null;
  if (cat === 'run' && hat.dist) {
    gap = steigungsbereinigt(g.v, g.dist, hoehe);
    summ.gap = rund(mittel(gap.filter((x) => x != null && x > 0.5)), 3);
    summ.ngp = rund(normalisiert(gap.map((x) => x ?? 0)), 3);
    summ.h_gap = histogramm(gap, 0.1);
  }
  if (DISTANZEN[cat] && hat.dist) summ.best = bestzeiten(g.dist, DISTANZEN[cat]);
  if (hat.hr && bewegt >= 1200) {
    if (cat === 'ride' && hat.pw) summ.decoupling = rund(entkopplung(g.pw.map((x) => x || 0), g.hr), 1);
    else if (cat === 'run') summ.decoupling = rund(entkopplung(g.v.map((x) => x || 0), g.hr), 1);
  }

  const detail = { id, streams: recs.length ? verlauf(recs, start) : { t: [] } };

  if (cat === 'swim') {
    summ.pool = rund(zahl(s.pool_length), 1);
    summ.strokes = ganz(zahl(s.total_cycles));
    if (bahnen.length) {
      detail.lengths = bahnen.map((l) => ({
        t: ganz(l.start_time - start), dur: rund(zahl(l.total_timer_time) || zahl(l.total_elapsed_time), 1),
        active: l.length_type !== 'idle', stroke: l.swim_stroke ?? null, strokes: ganz(zahl(l.total_strokes)),
      }));
      const aktiv = detail.lengths.filter((x) => x.active && x.dur);
      if (summ.pool && aktiv.length) {                    // im Becken zählen die Bahnen, nicht der Distanzkanal
        summ.best = bestzeitenBahnen(aktiv, summ.pool);
        summ.mm_v = null;
      }
    }
  }

  const arbeit = saetze.filter((x) => x.set_type !== 'rest');
  if (arbeit.length) {
    detail.sets = arbeit.map((x) => ({
      t: ganz((x.start_time ?? x.timestamp ?? start) - start), dur: rund(zahl(x.duration), 1), reps: ganz(zahl(x.repetitions)),
      kg: x.weight < 4095 ? rund(x.weight, 1) : null, ex: x.category ?? null,
    }));
    summ.sets = detail.sets.length;
    summ.reps = detail.sets.reduce((a, x) => a + (x.reps || 0), 0);
    summ.volume_kg = ganz(detail.sets.reduce((a, x) => a + (x.reps || 0) * (x.kg || 0), 0));
  }

  detail.laps = laps.map((l) => ({
    t: ganz(l.start_time - start), dur: rund(zahl(l.total_timer_time), 1), dist: rund(zahl(l.total_distance), 1),
    hr: ganz(zahl(l.avg_heart_rate)), hr_max: ganz(zahl(l.max_heart_rate)), pw: ganz(zahl(l.avg_power)), np: ganz(zahl(l.normalized_power)),
    v: rund(erste(l, 'enhanced_avg_speed', 'avg_speed'), 3), asc: ganz(zahl(l.total_ascent)), cad: ganz(zahl(l.avg_cadence)),
  }));
  if (['run', 'ride', 'other'].includes(cat) && hat.dist) {
    detail.splits = abschnitte(g.dist, g.hr, hoehe, gap, cat === 'ride' ? 5000 : 1000);
  }
  for (const k of Object.keys(summ)) if (summ[k] == null) delete summ[k];
  return { summ, detail };
}

/** Schnellste zusammenhängende Bahnfolge je Zieldistanz. */
function bestzeitenBahnen(aktiv, becken) {
  const d = aktiv.map((x) => x.dur);
  const out = {};
  for (const ziel of DISTANZEN.swim) {
    const n = Math.ceil(ziel / becken - 1e-9);
    if (n <= 0 || n > d.length) continue;
    let acc = d.slice(0, n).reduce((a, b) => a + b, 0);
    let best = acc;
    for (let i = n; i < d.length; i += 1) { acc += d[i] - d[i - n]; best = Math.min(best, acc); }
    out[ziel] = rund(best, 1);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Namen                                                               */
/* ------------------------------------------------------------------ */

const NAMEN = { run: 'Lauf', ride: 'Radfahrt', swim: 'Schwimmen', strength: 'Krafttraining' };
const ANDERE = {
  walking: 'Spaziergang', hiking: 'Wanderung', rowing: 'Rudern', indoor_rowing: 'Rudern', cross_country_skiing: 'Langlauf',
  alpine_skiing: 'Skifahren', backcountry: 'Skitour', yoga: 'Yoga', mobility: 'Mobilität', tennis: 'Tennis', rock_climbing: 'Klettern',
  indoor_climbing: 'Klettern', bouldering: 'Bouldern', stand_up_paddleboarding: 'SUP', sailing: 'Segeln', surfing: 'Surfen',
  kayaking: 'Kajak', soccer: 'Fußball', ice_skating: 'Eislaufen', inline_skating: 'Inlineskaten',
  fitness_equipment: 'Training', training: 'Training',
};

/** „Morgenlauf“, „Schwimmen am Abend“ — wenn die Datei keinen Namen mitbringt. */
export function standardname(a) {
  const h = Number(a.start.slice(11, 13));
  const teil = h < 5 ? 'Nacht' : h < 11 ? 'Morgen' : h < 14 ? 'Mittag' : h < 18 ? 'Nachmittag' : h < 22 ? 'Abend' : 'Nacht';
  if (a.cat === 'run' || a.cat === 'ride') return `${teil}${teil === 'Nachmittag' || teil === 'Mittag' ? 's' : ''}${NAMEN[a.cat].toLowerCase()}`;
  const was = a.cat === 'swim' && a.sub === 'open_water' ? 'Freiwasserschwimmen'
    : NAMEN[a.cat] || ANDERE[a.sub] || ANDERE[a.sport] || 'Aktivität';
  return teil === 'Nacht' ? `${was} in der Nacht` : `${was} am ${teil}`;
}
