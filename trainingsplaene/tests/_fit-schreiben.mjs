// _fit-schreiben.mjs — künstliche FIT-Dateien für die Prüfungen.
//
// Gerade genug vom Format, um Aktivitäten mit bekannten Werten zu erzeugen:
// konstantes Tempo, feste Herzfrequenz usw. Nachrechnen lässt sich dann alles
// von Hand.

const EPOCHE = 631065600;
const ENUM = [0x00, 1, 'Uint8', 0xFF];
const U8 = [0x02, 1, 'Uint8', 0xFF];
const U16 = [0x84, 2, 'Uint16', 0xFFFF];
const U32 = [0x86, 4, 'Uint32', 0xFFFFFFFF];
const S32 = [0x85, 4, 'Int32', 0x7FFFFFFF];

// Nachricht -> [Nummer, Feld -> [Feldnummer, Typ, Faktor, Versatz]]
const PROFIL = {
  file_id: [0, { type: [0, ENUM], manufacturer: [1, U16], product: [2, U16], time_created: [4, U32] }],
  record: [20, {
    timestamp: [253, U32], lat: [0, S32, 2 ** 31 / 180], lon: [1, S32, 2 ** 31 / 180], altitude: [2, U16, 5, 500], heart_rate: [3, U8],
    cadence: [4, U8], distance: [5, U32, 100], speed: [6, U16, 1000], power: [7, U16],
  }],
  lap: [19, { timestamp: [253, U32], start_time: [2, U32], total_elapsed_time: [7, U32, 1000], total_timer_time: [8, U32, 1000], total_distance: [9, U32, 100], avg_heart_rate: [15, U8] }],
  length: [101, { start_time: [2, U32], total_elapsed_time: [3, U32, 1000], total_timer_time: [4, U32, 1000], total_strokes: [5, U16], swim_stroke: [7, ENUM], length_type: [12, ENUM] }],
  set: [225, { timestamp: [254, U32], duration: [0, U32, 1000], repetitions: [3, U16], weight: [4, U16, 16], set_type: [5, U8], start_time: [6, U32], category: [7, U16] }],
  session: [18, {
    timestamp: [253, U32], start_time: [2, U32], sport: [5, ENUM], sub_sport: [6, ENUM], total_elapsed_time: [7, U32, 1000],
    total_timer_time: [8, U32, 1000], total_distance: [9, U32, 100], total_cycles: [10, U32], total_calories: [11, U16],
    avg_cadence: [18, U8], pool_length: [44, U16, 100],
  }],
  activity: [34, { timestamp: [253, U32], local_timestamp: [5, U32] }],
};
const SPORT = { run: [1, 0], ride: [2, 7], swim: [5, 17], strength: [10, 20], hike: [17, 0], transition: [3, 0], multi: [18, 0] };

function pruefsumme(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i += 1) crc = crc & 1 ? (crc >> 1) ^ 0xA001 : crc >> 1;
  }
  return crc;
}

/** [[name, {feld: wert}], …] -> FIT-Datei */
export function fitDatei(nachrichten, { bigEndian = false } = {}) {
  const le = !bigEndian;
  const teile = [];
  const defs = new Map();
  for (const [name, werte] of nachrichten) {
    const [nummer, felder] = PROFIL[name];
    const keys = Object.keys(felder);
    if (!defs.has(name)) {
      defs.set(name, defs.size);
      const d = new DataView(new ArrayBuffer(6 + keys.length * 3));
      d.setUint8(0, 0x40 | defs.get(name));
      d.setUint8(2, le ? 0 : 1);
      d.setUint16(3, nummer, le);
      d.setUint8(5, keys.length);
      keys.forEach((k, i) => { const [nr, [typ, laenge]] = felder[k]; [nr, laenge, typ].forEach((v, j) => d.setUint8(6 + i * 3 + j, v)); });
      teile.push(new Uint8Array(d.buffer));
    }
    const d = new DataView(new ArrayBuffer(1 + keys.reduce((s, k) => s + felder[k][1][1], 0)));
    d.setUint8(0, defs.get(name));
    let p = 1;
    for (const k of keys) {
      const [, [, laenge, art, leer], faktor = 1, versatz = 0] = felder[k];
      const v = werte[k];
      d[`set${art}`](p, v == null ? leer : Math.round((v + versatz) * faktor), le);
      p += laenge;
    }
    teile.push(new Uint8Array(d.buffer));
  }
  const n = teile.reduce((s, t) => s + t.length, 0);
  const out = new Uint8Array(14 + n + 2);
  const d = new DataView(out.buffer);
  out.set([14, 0x20, 0, 0]);
  d.setUint32(4, n, true);
  out.set([0x2E, 0x46, 0x49, 0x54], 8);
  d.setUint16(12, pruefsumme(out.subarray(0, 12)), true);
  let p = 14;
  for (const t of teile) { out.set(t, p); p += t.length; }
  d.setUint16(p, pruefsumme(out.subarray(0, p)), true);
  return out;
}

/**
 * Eine Aktivität mit gleichmäßigem Verlauf.
 * @param {object} o
 * @param {'run'|'ride'|'swim'|'strength'|'hike'} o.art
 * @param {string} o.start  Ortszeit, 'YYYY-MM-DDTHH:MM'; `zone` in Stunden
 * @param {number} o.min    Bewegungszeit
 */
export function aktivitaet({ art, start, zone = 1, min, km = 0, hf = 140, watt, steigung = 0, pause = 0, gps = true, runden = 1, bahnen, saetze, schritt = 1, kadenz, gewackel = 0, bigEndian }) {
  const t0 = Date.parse(`${start}:00Z`) / 1000 - zone * 3600 - EPOCHE;
  const sek = Math.round(min * 60);
  const v = (km * 1000) / sek;
  const [sport, sub_sport] = SPORT[art];
  const msgs = [['file_id', { type: 4, manufacturer: 1, product: 4024, time_created: t0 }]];
  const ort = (m) => (gps && km ? { lat: 47.07 + Math.sin(m / 2200) * 0.018, lon: 15.43 + (1 - Math.cos(m / 2200)) * 0.027 } : {});
  const halb = Math.floor(sek / 2);
  const uhr = (s) => t0 + s + (s > halb ? pause : 0);      // Pause in der Mitte
  if (!bahnen) {
    let m = 0;
    for (let s = 0; s <= sek; s += schritt) {
      const welle = gewackel ? 1 + gewackel * Math.sin(s / 47) + gewackel * 0.5 * Math.sin(s / 13) : 1;
      if (s) m += v * schritt * welle;
      msgs.push(['record', {
        timestamp: uhr(s), ...ort(m), distance: km ? m : null, speed: km ? v * welle : null, heart_rate: hf && Math.round(hf + (gewackel ? 9 * Math.sin(s / 90) + (12 * s) / sek - 6 : 0)),
        altitude: km ? 350 + m * steigung + (gewackel ? 35 * Math.sin(m / 900) : 0) : null, power: watt ? watt * welle : null, cadence: kadenz,
      }]);
    }
  }
  for (let i = 0; i < runden; i += 1) {
    const a = Math.round((sek * i) / runden); const b = Math.round((sek * (i + 1)) / runden);
    msgs.push(['lap', { timestamp: uhr(b), start_time: uhr(a), total_elapsed_time: b - a, total_timer_time: b - a, total_distance: km ? v * (b - a) : null, avg_heart_rate: hf }]);
  }
  for (const [i, b] of (bahnen || []).entries()) {
    const davor = bahnen.slice(0, i).reduce((x, y) => x + y.sek, 0);
    msgs.push(['length', { start_time: t0 + davor, total_elapsed_time: b.sek, total_timer_time: b.sek, total_strokes: b.zuege, swim_stroke: 0, length_type: b.pause ? 0 : 1 }]);
  }
  for (const [i, x] of (saetze || []).entries()) {
    msgs.push(['set', { timestamp: t0 + i * 120, start_time: t0 + i * 120, duration: 40, repetitions: x.wdh, weight: x.kg, set_type: 1, category: x.uebung }]);
  }
  msgs.push(['session', {
    timestamp: uhr(sek), start_time: t0, sport, sub_sport, total_elapsed_time: sek + pause, total_timer_time: sek, total_distance: km * 1000 || null,
    total_calories: Math.round(min * 10), pool_length: bahnen ? 25 : null, avg_cadence: kadenz,
  }]);
  msgs.push(['activity', { timestamp: uhr(sek), local_timestamp: uhr(sek) + zone * 3600 }]);
  return fitDatei(msgs, { bigEndian });
}

/** ZIP ohne Kompression, wie es jedes Programm lesen kann. */
export function zip(dateien) {
  const enc = new TextEncoder();
  const teile = []; const verzeichnis = [];
  let ort = 0;
  for (const [name, daten] of dateien) {
    const n = enc.encode(name);
    const kopf = new DataView(new ArrayBuffer(30));
    kopf.setUint32(0, 0x04034B50, true); kopf.setUint32(18, daten.length, true); kopf.setUint32(22, daten.length, true); kopf.setUint16(26, n.length, true);
    const eintrag = new DataView(new ArrayBuffer(46));
    eintrag.setUint32(0, 0x02014B50, true); eintrag.setUint32(20, daten.length, true); eintrag.setUint32(24, daten.length, true);
    eintrag.setUint16(28, n.length, true); eintrag.setUint32(42, ort, true);
    teile.push(new Uint8Array(kopf.buffer), n, daten);
    verzeichnis.push(new Uint8Array(eintrag.buffer), n);
    ort += 30 + n.length + daten.length;
  }
  const laenge = verzeichnis.reduce((s, t) => s + t.length, 0);
  const schluss = new DataView(new ArrayBuffer(22));
  schluss.setUint32(0, 0x06054B50, true); schluss.setUint16(8, dateien.length, true); schluss.setUint16(10, dateien.length, true);
  schluss.setUint32(12, laenge, true); schluss.setUint32(16, ort, true);
  return Buffer.concat([...teile, ...verzeichnis, new Uint8Array(schluss.buffer)]);
}
