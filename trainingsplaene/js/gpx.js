// gpx.js — GPX- und TCX-Dateien lesen, in dieselben Nachrichten wie fit.js.
//
// Beide Formate enthalten weniger als FIT: keine Bahnen, keine Sätze, GPX auch
// keine Distanz und keine Runden. Was fehlt, wird aus den Punkten bestimmt.

import { KeineAktivitaet } from './fit.js';

const alle = (el, name) => [...el.getElementsByTagNameNS('*', name)];
const kind = (el, name) => [...el.children].find((c) => c.localName === name) || null;
const text = (el) => (el ? el.textContent.trim() : '');
const zahl = (el) => { const s = text(el); const v = Number(s); return s && Number.isFinite(v) ? v : null; };
const zeit = (el) => { const v = Date.parse(text(el)); return Number.isNaN(v) ? null : v / 1000; };
const summe = (xs) => (xs.some((x) => x != null) ? xs.reduce((a, x) => a + (x ?? 0), 0) : null);

function strecke(a, b) {
  const g = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * g) / 2) ** 2
    + Math.cos(a.lat * g) * Math.cos(b.lat * g) * Math.sin(((b.lon - a.lon) * g) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distanz (falls sie fehlt) und geglättetes Tempo aus den Punkten. */
function ergaenzen(recs) {
  if (!recs.some((r) => r.distance != null)) {
    let d = 0; let vor = null;
    for (const r of recs) {
      if (r.lat == null) continue;
      if (vor) d += strecke(vor, r);
      r.distance = d;
      vor = r;
    }
  }
  if (recs.some((r) => r.speed != null)) return;
  // Mittel über ±5 s, aber nie über eine Pause (> 12 s) hinweg.
  for (let i = 0, a = 0, b = 0; i < recs.length; i += 1) {
    const t = recs[i].timestamp;
    while (a < i && recs[a].timestamp < t - 5) a += 1;
    for (let k = i; k > a; k -= 1) if (recs[k].timestamp - recs[k - 1].timestamp > 12) { a = k; break; }
    b = Math.max(b, i);
    while (b + 1 < recs.length && recs[b + 1].timestamp <= t + 5 && recs[b + 1].timestamp - recs[b].timestamp <= 12) b += 1;
    const dt = recs[b].timestamp - recs[a].timestamp;
    if (dt > 0 && recs[a].distance != null && recs[b].distance != null) recs[i].speed = (recs[b].distance - recs[a].distance) / dt;
  }
}

/** Sportart aus einer freien Bezeichnung, ersatzweise aus dem Tempo. */
function sportart(bezeichnung, recs) {
  const s = (bezeichnung || '').toLowerCase();
  if (/run|lauf|jog|trail/.test(s) || s === '9') return ['running', /trail/.test(s) ? 'trail' : null];
  if (/cycl|bik|ride|rad|velo/.test(s) || s === '1') return ['cycling', null];
  if (/swim|schwimm/.test(s)) return ['swimming', /open|frei/.test(s) ? 'open_water' : null];
  if (/hik|wander/.test(s) || s === '4') return ['hiking', null];
  if (/walk|geh|spazier/.test(s) || s === '10') return ['walking', null];
  if (/cross.?country|nordic|langlauf/.test(s)) return ['cross_country_skiing', null];
  if (/row|ruder/.test(s)) return ['rowing', null];
  if (/strength|weight|kraft/.test(s)) return ['training', 'strength_training'];
  if (/ski|snowboard/.test(s)) return ['alpine_skiing', null];
  if (s && s !== 'other' && s !== 'sonstiges') return ['generic', null];
  const v = recs.map((r) => r.speed).filter((x) => x > 0.5).sort((a, b) => a - b);
  const mitte = v[Math.floor(v.length / 2)];
  if (!mitte) return ['generic', null];
  return [mitte < 2 ? 'walking' : mitte < 5.3 ? 'running' : 'cycling', null];
}

function gpx(doc) {
  const spur = alle(doc, 'trk')[0];
  const recs = alle(doc, 'trkpt').map((p) => {
    const ext = kind(p, 'extensions');
    const wert = (...namen) => { for (const n of namen) { const e = ext && alle(ext, n)[0]; if (e) return zahl(e); } return null; };
    return {
      timestamp: zeit(kind(p, 'time')), lat: Number(p.getAttribute('lat')), lon: Number(p.getAttribute('lon')),
      altitude: zahl(kind(p, 'ele')), heart_rate: wert('hr'), cadence: wert('cad', 'cadence'),
      power: wert('power', 'PowerInWatts'), temperature: wert('atemp'), speed: wert('speed'),
    };
  }).filter((r) => r.timestamp != null);
  if (recs.length < 2) throw new KeineAktivitaet('GPX-Datei ohne Zeitangaben (eine Route, keine Aufzeichnung)');
  recs.sort((a, b) => a.timestamp - b.timestamp);
  ergaenzen(recs);
  const [sport, sub] = sportart(text(kind(spur, 'type')), recs);
  const kad = recs.map((r) => r.cadence).filter((x) => x != null);
  return [{
    record: recs,
    session: [{
      start_time: recs[0].timestamp, timestamp: recs[recs.length - 1].timestamp, sport, sub_sport: sub,
      total_elapsed_time: recs[recs.length - 1].timestamp - recs[0].timestamp,
      avg_cadence: kad.length ? kad.reduce((a, b) => a + b, 0) / kad.length : null,
    }],
    name: text(kind(spur, 'name')) || null,
    geraet: null,
  }];
}

function tcx(doc) {
  return alle(doc, 'Activity').map((akt) => {
    const laps = alle(akt, 'Lap').map((l) => ({
      start_time: Date.parse(l.getAttribute('StartTime')) / 1000 || null,
      total_timer_time: zahl(kind(l, 'TotalTimeSeconds')), total_distance: zahl(kind(l, 'DistanceMeters')),
      max_speed: zahl(kind(l, 'MaximumSpeed')), total_calories: zahl(kind(l, 'Calories')),
      avg_heart_rate: zahl(kind(l, 'AverageHeartRateBpm')), max_heart_rate: zahl(kind(l, 'MaximumHeartRateBpm')),
      avg_cadence: zahl(kind(l, 'Cadence')),
    }));
    for (const l of laps) l.avg_speed = l.total_distance && l.total_timer_time ? l.total_distance / l.total_timer_time : null;
    const recs = alle(akt, 'Trackpoint').map((p) => {
      const ort = kind(p, 'Position');
      const ext = kind(p, 'Extensions');
      const wert = (n) => { const e = ext && alle(ext, n)[0]; return e ? zahl(e) : null; };
      return {
        timestamp: zeit(kind(p, 'Time')), lat: ort && zahl(kind(ort, 'LatitudeDegrees')), lon: ort && zahl(kind(ort, 'LongitudeDegrees')),
        altitude: zahl(kind(p, 'AltitudeMeters')), distance: zahl(kind(p, 'DistanceMeters')), heart_rate: zahl(kind(p, 'HeartRateBpm')),
        cadence: zahl(kind(p, 'Cadence')) ?? wert('RunCadence'), speed: wert('Speed'), power: wert('Watts'),
      };
    }).filter((r) => r.timestamp != null).sort((a, b) => a.timestamp - b.timestamp);
    if (!recs.length && !laps.length) return null;
    ergaenzen(recs);
    const start = laps[0]?.start_time ?? recs[0].timestamp;
    const ende = recs.length ? recs[recs.length - 1].timestamp : start + (summe(laps.map((l) => l.total_timer_time)) || 0);
    const [sport, sub] = sportart(akt.getAttribute('Sport'), recs);
    const kad = recs.map((r) => r.cadence).filter((x) => x != null);
    const geraet = text(kind(kind(akt, 'Creator') || akt, 'Name'));
    return {
      record: recs, lap: laps.filter((l) => l.start_time != null),
      session: [{
        start_time: start, timestamp: ende, sport, sub_sport: sub, total_elapsed_time: ende - start,
        total_timer_time: summe(laps.map((l) => l.total_timer_time)), total_distance: summe(laps.map((l) => l.total_distance)),
        total_calories: summe(laps.map((l) => l.total_calories)),
        max_speed: laps.reduce((m, l) => Math.max(m, l.max_speed || 0), 0) || null,
        avg_cadence: kad.length ? kad.reduce((a, b) => a + b, 0) / kad.length : null,
      }],
      name: null, geraet: geraet || null,
    };
  }).filter(Boolean);
}

/** @returns {object[]}  je Aktivität in der Datei ein Satz Nachrichten */
export function leseXml(inhalt) {
  const doc = new DOMParser().parseFromString(inhalt, 'application/xml');
  const wurzel = doc.documentElement.localName;
  if (doc.getElementsByTagName('parsererror').length) throw new KeineAktivitaet('die Datei ist beschädigt');
  const out = wurzel === 'gpx' ? gpx(doc) : wurzel === 'TrainingCenterDatabase' ? tcx(doc) : null;
  if (!out) throw new KeineAktivitaet('kein bekanntes Format');
  if (!out.length) throw new KeineAktivitaet('enthält keine Aktivität');
  return out;
}
