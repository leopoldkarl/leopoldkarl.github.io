// fit.js — FIT-Dateien lesen.
//
// Nur so viel vom Format, wie die Aufbereitung braucht: Kopf, Definitions- und
// Datensätze (beide Byte-Reihenfolgen, komprimierte Zeitstempel, Entwickler-
// felder überspringen, mehrere Dateien hintereinander). Gelesen werden die
// Nachrichten in PROFIL; alles andere wird überlesen.
//
// Zeitangaben kommen als Unix-Sekunden heraus, Koordinaten in Grad.

import { garminName } from './geraete.js';

const EPOCHE = 631065600;              // 1989-12-31T00:00:00Z
const ZEIT = 'zeit';
const GRAD = 180 / 2 ** 31;

export class KeineAktivitaet extends Error {}

/* ------------------------------------------------------------------ */
/* Profil: Nachricht -> Feldnummer -> [Name, Teiler, Versatz]          */
/* ------------------------------------------------------------------ */

const PROFIL = {
  0: ['file_id', { 0: ['type'], 1: ['manufacturer'], 2: ['product'], 8: ['product_name'] }],
  12: ['sport', { 0: ['sport'], 1: ['sub_sport'] }],
  18: ['session', {
    253: ['timestamp', ZEIT], 2: ['start_time', ZEIT], 5: ['sport'], 6: ['sub_sport'],
    7: ['total_elapsed_time', 1000], 8: ['total_timer_time', 1000], 9: ['total_distance', 100],
    10: ['total_cycles'], 11: ['total_calories'], 14: ['avg_speed', 1000], 15: ['max_speed', 1000],
    16: ['avg_heart_rate'], 17: ['max_heart_rate'], 18: ['avg_cadence'], 20: ['avg_power'], 21: ['max_power'],
    22: ['total_ascent'], 23: ['total_descent'], 24: ['total_training_effect', 10], 44: ['pool_length', 100],
    92: ['avg_fractional_cadence', 128], 124: ['enhanced_avg_speed', 1000], 125: ['enhanced_max_speed', 1000],
    137: ['total_anaerobic_training_effect', 10],
  }],
  19: ['lap', {
    2: ['start_time', ZEIT], 8: ['total_timer_time', 1000], 9: ['total_distance', 100], 13: ['avg_speed', 1000],
    15: ['avg_heart_rate'], 16: ['max_heart_rate'], 17: ['avg_cadence'], 19: ['avg_power'], 21: ['total_ascent'],
    33: ['normalized_power'], 110: ['enhanced_avg_speed', 1000],
  }],
  20: ['record', {
    253: ['timestamp', ZEIT], 0: ['lat', GRAD], 1: ['lon', GRAD], 2: ['altitude', 5, 500], 3: ['heart_rate'],
    4: ['cadence'], 5: ['distance', 100], 6: ['speed', 1000], 7: ['power'], 13: ['temperature'],
    53: ['fractional_cadence', 128], 73: ['enhanced_speed', 1000], 78: ['enhanced_altitude', 5, 500],
  }],
  34: ['activity', { 253: ['timestamp', ZEIT], 5: ['local_timestamp', ZEIT] }],
  101: ['length', {
    2: ['start_time', ZEIT], 3: ['total_elapsed_time', 1000], 4: ['total_timer_time', 1000],
    5: ['total_strokes'], 7: ['swim_stroke'], 12: ['length_type'],
  }],
  132: ['hr', {
    253: ['timestamp', ZEIT], 0: ['fractional_timestamp', 32768], 1: ['time256', 256],
    6: ['filtered_bpm'], 9: ['event_timestamp', 1024], 10: ['event_timestamp_12'],
  }],
  225: ['set', {
    254: ['timestamp', ZEIT], 0: ['duration', 1000], 3: ['repetitions'], 4: ['weight', 16],
    5: ['set_type'], 6: ['start_time', ZEIT], 7: ['category'],
  }],
};

const SPORT = {
  0: 'generic', 1: 'running', 2: 'cycling', 3: 'transition', 4: 'fitness_equipment', 5: 'swimming', 6: 'basketball',
  7: 'soccer', 8: 'tennis', 9: 'american_football', 10: 'training', 11: 'walking', 12: 'cross_country_skiing',
  13: 'alpine_skiing', 14: 'snowboarding', 15: 'rowing', 16: 'mountaineering', 17: 'hiking', 18: 'multisport',
  19: 'paddling', 20: 'flying', 21: 'e_biking', 22: 'motorcycling', 23: 'boating', 24: 'driving', 25: 'golf',
  27: 'horseback_riding', 30: 'inline_skating', 31: 'rock_climbing', 32: 'sailing', 33: 'ice_skating',
  35: 'snowshoeing', 37: 'stand_up_paddleboarding', 38: 'surfing', 41: 'kayaking', 42: 'rafting', 43: 'windsurfing',
  44: 'kitesurfing', 47: 'boxing', 48: 'floor_climbing', 53: 'diving', 62: 'hiit', 64: 'racket', 67: 'meditation',
  69: 'disc_golf', 70: 'team_sport', 75: 'volleyball', 83: 'dance', 84: 'jump_rope', 86: 'mobility', 88: 'canoeing',
};
const SUB_SPORT = {
  0: 'generic', 1: 'treadmill', 2: 'street', 3: 'trail', 4: 'track', 5: 'spin', 6: 'indoor_cycling', 7: 'road',
  8: 'mountain', 9: 'downhill', 10: 'recumbent', 11: 'cyclocross', 12: 'hand_cycling', 13: 'track_cycling',
  14: 'indoor_rowing', 15: 'elliptical', 16: 'stair_climbing', 17: 'lap_swimming', 18: 'open_water',
  19: 'flexibility_training', 20: 'strength_training', 21: 'warm_up', 22: 'match', 23: 'exercise', 24: 'challenge',
  25: 'indoor_skiing', 26: 'cardio_training', 27: 'indoor_walking', 28: 'e_bike_fitness', 29: 'bmx',
  30: 'casual_walking', 31: 'speed_walking', 32: 'bike_to_run_transition', 33: 'run_to_bike_transition',
  34: 'swim_to_bike_transition', 37: 'backcountry', 38: 'resort', 42: 'skate_skiing', 43: 'yoga', 44: 'pilates',
  45: 'indoor_running', 46: 'gravel_cycling', 47: 'e_bike_mountain', 48: 'commuting', 49: 'mixed_surface',
  58: 'virtual_activity', 59: 'obstacle', 62: 'breathing', 67: 'ultra', 68: 'indoor_climbing', 69: 'bouldering',
  70: 'hiit', 78: 'triathlon', 79: 'duathlon', 80: 'brick', 81: 'swim_run', 84: 'pickleball', 85: 'padel',
  94: 'squash', 95: 'badminton', 97: 'table_tennis', 254: 'all',
};
const LAGE = { 0: 'freestyle', 1: 'backstroke', 2: 'breaststroke', 3: 'butterfly', 4: 'drill', 5: 'mixed', 6: 'im', 7: 'im' };
const UEBUNG = ['bench_press', 'calf_raise', 'cardio', 'carry', 'chop', 'core', 'crunch', 'curl', 'deadlift', 'flye',
  'hip_raise', 'hip_stability', 'hip_swing', 'hyperextension', 'lateral_raise', 'leg_curl', 'leg_raise', 'lunge',
  'olympic_lift', 'plank', 'plyo', 'pull_up', 'push_up', 'row', 'shoulder_press', 'shoulder_stability', 'shrug',
  'sit_up', 'squat', 'total_body', 'triceps_extension', 'warm_up', 'run'];
const HERSTELLER = { 23: 'Suunto', 32: 'Wahoo', 70: 'Sigma', 115: 'iGPSPORT', 123: 'Polar', 258: 'Lezyne', 260: 'Zwift',
  265: 'Strava', 267: 'Bryton', 289: 'Hammerhead', 294: 'COROS', 310: 'Decathlon', 348: 'Huawei' };

/* ------------------------------------------------------------------ */
/* Grundtypen                                                          */
/* ------------------------------------------------------------------ */

// Nummer des Grundtyps -> [Länge, Lesefunktion, „kein Wert“]
const TYP = [
  [1, (d, p) => d.getUint8(p), 0xFF],                     // enum
  [1, (d, p) => d.getInt8(p), 0x7F],
  [1, (d, p) => d.getUint8(p), 0xFF],
  [2, (d, p, le) => d.getInt16(p, le), 0x7FFF],
  [2, (d, p, le) => d.getUint16(p, le), 0xFFFF],
  [4, (d, p, le) => d.getInt32(p, le), 0x7FFFFFFF],
  [4, (d, p, le) => d.getUint32(p, le), 0xFFFFFFFF],
  null,                                                   // 7: Zeichenkette
  [4, (d, p, le) => d.getFloat32(p, le), NaN],
  [8, (d, p, le) => d.getFloat64(p, le), NaN],
  [1, (d, p) => d.getUint8(p), 0],                        // …z: 0 heißt „kein Wert“
  [2, (d, p, le) => d.getUint16(p, le), 0],
  [4, (d, p, le) => d.getUint32(p, le), 0],
  [1, (d, p) => d.getUint8(p), 0xFF],                     // byte
  [8, (d, p, le) => Number(d.getBigInt64(p, le)), 0x7FFFFFFFFFFFFFFF],
  [8, (d, p, le) => Number(d.getBigUint64(p, le)), 0xFFFFFFFFFFFFFFFF],
  [8, (d, p, le) => Number(d.getBigUint64(p, le)), 0],
];
const TEXT = 7;
const utf8 = new TextDecoder();

/** Rohwert eines Feldes: Zahl, Zeichenkette, Liste oder null. */
function lies(d, pos, feld, le) {
  if (feld.typ === TEXT) {
    let ende = pos;
    while (ende < pos + feld.groesse && d.getUint8(ende)) ende += 1;
    return ende > pos ? utf8.decode(new Uint8Array(d.buffer, d.byteOffset + pos, ende - pos)) : null;
  }
  const [laenge, fn, leer] = TYP[feld.typ];
  const n = feld.groesse / laenge;
  if (n === 1) {
    const v = fn(d, pos, le);
    return v === leer || Number.isNaN(v) ? null : v;
  }
  const out = [];
  let etwas = false;
  for (let i = 0; i < n; i += 1) {
    const v = fn(d, pos + i * laenge, le);
    out.push(v);
    if (v !== leer && !Number.isNaN(v)) etwas = true;
  }
  return etwas ? out : null;
}

/* ------------------------------------------------------------------ */
/* Datei                                                               */
/* ------------------------------------------------------------------ */

function definition(d, pos, kopf) {
  const le = d.getUint8(pos + 1) === 0;
  const nummer = d.getUint16(pos + 2, le);
  const anzahl = d.getUint8(pos + 4);
  const [name, profil] = PROFIL[nummer] || [null, {}];
  const felder = [];
  let laenge = 0;
  let p = pos + 5;
  for (let i = 0; i < anzahl; i += 1, p += 3) {
    const nr = d.getUint8(p);
    const groesse = d.getUint8(p + 1);
    let typ = d.getUint8(p + 2) & 0x1F;
    // Länge passt nicht zum Typ (kommt vor): als Bytes lesen statt zu raten.
    if (!TYP[typ] ? typ !== TEXT : groesse % TYP[typ][0] !== 0) typ = 13;
    const was = profil[nr];
    if (was) felder.push({ name: was[0], teiler: was[1], versatz: was[2] || 0, typ, groesse, ab: laenge });
    laenge += groesse;
  }
  if (kopf & 0x20) {                                      // Entwicklerfelder: nur Länge
    const n = d.getUint8(p);
    p += 1;
    for (let i = 0; i < n; i += 1, p += 3) laenge += d.getUint8(p + 1);
  }
  const zeit = felder.find((f) => f.name === 'timestamp' && f.typ === 6 && f.groesse === 4);
  return { def: { name, le, felder, laenge, zeit }, weiter: p };
}

function datensatz(d, pos, def, zeitstempel) {
  const m = {};
  for (const f of def.felder) {
    const roh = lies(d, pos + f.ab, f, def.le);
    if (roh == null) continue;
    if (f.teiler === ZEIT) { if (typeof roh === 'number') m[f.name] = roh + EPOCHE; }
    else if (f.teiler === GRAD) m[f.name] = roh * GRAD;
    else if (f.teiler && typeof roh === 'number') m[f.name] = roh / f.teiler - f.versatz;
    else if (f.teiler && Array.isArray(roh)) m[f.name] = roh.map((v) => v / f.teiler - f.versatz);
    else m[f.name] = roh;
  }
  if (zeitstempel != null && m.timestamp == null) m.timestamp = zeitstempel + EPOCHE;
  return m;
}

const istFit = (d, ab) => d.byteLength - ab >= 12 && d.getUint8(ab) >= 12 && d.getUint32(ab + 8, false) === 0x2E464954;

/** Eine Datei ab `ab` einlesen, in `msgs` sammeln. Rückgabe: Anfang der nächsten. */
function datei(d, ab, msgs) {
  const kopf = d.getUint8(ab);
  const ende = Math.min(d.byteLength, ab + kopf + d.getUint32(ab + 4, true));
  const defs = new Array(16);
  let letzte = null;                                      // letzter Zeitstempel, roh
  let pos = ab + kopf;
  while (pos < ende) {
    const h = d.getUint8(pos);
    pos += 1;
    if (!(h & 0x80) && (h & 0x40)) {
      const r = definition(d, pos, h);
      defs[h & 0x0F] = r.def;
      pos = r.weiter;
      continue;
    }
    const def = defs[h & 0x80 ? (h >> 5) & 0x03 : h & 0x0F];
    if (!def) throw new RangeError('Datensatz ohne Definition');
    if (pos + def.laenge > d.byteLength) break;           // abgeschnittene Datei
    let stempel = null;
    if (h & 0x80) {
      if (letzte != null) {
        const t = h & 0x1F;
        letzte = letzte - (letzte & 0x1F) + t + (t < (letzte & 0x1F) ? 32 : 0);
      }
      stempel = letzte;
    } else if (def.zeit) {
      const roh = d.getUint32(pos + def.zeit.ab, def.le);
      if (roh !== 0xFFFFFFFF) letzte = roh;
    }
    if (def.name) (msgs[def.name] ||= []).push(datensatz(d, pos, def, stempel));
    pos += def.laenge;
  }
  return ab + kopf + d.getUint32(ab + 4, true) + 2;       // + Prüfsumme
}

/* ------------------------------------------------------------------ */
/* Herzfrequenz aus dem Gurtspeicher                                   */
/* ------------------------------------------------------------------ */

// Gurte mit eigenem Speicher (z. B. beim Schwimmen) liefern die Herzfrequenz
// nach dem Training als hr-Nachrichten nach: je Schlag eine Zeit im Takt des
// Gurts und eine HF. Hier werden sie auf die Sekunden der Aufzeichnung verteilt.

function zwoelfBit(bytes) {
  const out = [];
  for (let i = 0; i + 2 < bytes.length; i += 3) {
    out.push(bytes[i] | ((bytes[i + 1] & 0x0F) << 8), (bytes[i + 1] >> 4) | (bytes[i + 2] << 4));
  }
  return out;
}

const liste = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

export function schlaege(hr) {
  const out = [];
  let anker = null;                                       // Uhrzeit …
  let ankerTakt = 0;                                      // … zu diesem Gurt-Takt (Sekunden)
  let takt = 0;                                           // laufender Takt in 1/1024 s
  for (const m of hr) {
    let zeiten = liste(m.event_timestamp);
    if (zeiten.length) takt = Math.round(zeiten[zeiten.length - 1] * 1024);
    else {
      zeiten = zwoelfBit(liste(m.event_timestamp_12)).map((v) => {
        takt += (v - (takt & 0xFFF)) & 0xFFF;             // nur die unteren 12 Bit kommen mit
        return takt / 1024;
      });
    }
    if (m.timestamp != null) {
      anker = m.timestamp + (m.fractional_timestamp ?? m.time256 ?? 0);
      if (zeiten.length) [ankerTakt] = zeiten;
    }
    const bpm = liste(m.filtered_bpm);
    if (anker == null || bpm.length !== zeiten.length) continue;
    zeiten.forEach((z, i) => {
      const t = anker + (z - ankerTakt);
      // Lücken bis 5 s mit dem letzten Wert füllen, im Viertelsekundentakt.
      const vor = out[out.length - 1];
      if (vor) for (let k = 1; k <= 20 && t - vor.t - (k - 1) * 0.25 > 0.25; k += 1) out.push({ t: vor.t + k * 0.25, bpm: vor.bpm });
      out.push({ t, bpm: bpm[i] });
    });
  }
  return out;
}

function gurtEinmischen(msgs) {
  if (!msgs.hr?.length || !msgs.record?.length) return;
  const s = schlaege(msgs.hr);
  let i = 0;
  let von = null;
  for (const r of msgs.record) {
    if (r.timestamp == null) continue;
    const bis = r.timestamp;
    if (von == null || von === bis) { von = bis - 1; i = Math.max(0, i - 1); }
    let summe = 0;
    let n = 0;
    while (i < s.length && s[i].t <= bis) {
      if (s[i].t > von) { summe += s[i].bpm; n += 1; }
      i += 1;
    }
    if (i < s.length) {                                   // sonst reicht der Gurt nicht bis hierher
      if (n) r.heart_rate = Math.floor(summe / n + 0.5);
      von = bis;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Öffentlich                                                          */
/* ------------------------------------------------------------------ */

const benannt = (msgs, name, feld, tabelle) => {
  for (const m of msgs[name] || []) if (m[feld] != null) m[feld] = tabelle[liste(m[feld])[0]] ?? null;
};

/**
 * @param {Uint8Array} bytes
 * @returns {object}  Nachrichten je Art, z. B. { session: […], record: […], lap: […] }
 */
export function leseFit(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!istFit(d, 0)) throw new KeineAktivitaet('keine FIT-Datei');
  const msgs = {};
  try {
    for (let ab = 0; istFit(d, ab);) ab = datei(d, ab, msgs);
  } catch (e) {
    // Beschädigtes Ende: behalten, was lesbar war.
    if (!(e instanceof RangeError) || !(msgs.record || msgs.session)) throw new KeineAktivitaet('FIT-Datei ist beschädigt');
  }
  const kopf = msgs.file_id?.[0] || {};
  if (kopf.type != null && kopf.type !== 4) throw new KeineAktivitaet('FIT-Datei, aber keine Aktivität');
  benannt(msgs, 'session', 'sport', SPORT);
  benannt(msgs, 'session', 'sub_sport', SUB_SPORT);
  benannt(msgs, 'sport', 'sport', SPORT);
  benannt(msgs, 'sport', 'sub_sport', SUB_SPORT);
  benannt(msgs, 'length', 'swim_stroke', LAGE);
  benannt(msgs, 'length', 'length_type', { 0: 'idle', 1: 'active' });
  benannt(msgs, 'set', 'set_type', { 0: 'rest', 1: 'active' });
  benannt(msgs, 'set', 'category', UEBUNG);
  gurtEinmischen(msgs);
  msgs.geraet = (kopf.manufacturer === 1 && garminName(kopf.product)) || kopf.product_name || HERSTELLER[kopf.manufacturer] || null;
  return msgs;
}
