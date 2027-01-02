// apple.js — Trainings aus Apple Health, wie sie die iPhone-App „Health Auto
// Export“ verschickt (JSON, Version 2), in dieselben Nachrichten wie fit.js.
// Format: https://help.healthyapps.dev/en/health-auto-export/export-format/workouts/
//
// Apple liefert getrennte Reihen: die Strecke sekündlich, den Puls alle paar
// Sekunden, Distanz in Häppchen. Hier werden daraus Messpunkte mit allem.

import { KeineAktivitaet } from './fit.js';
import { ergaenzen, sportart } from './gpx.js';
import { kategorie } from './aufbereitung.js';

const METER = { km: 1000, m: 1, mi: 1609.344, yd: 0.9144, ft: 0.3048 };
const HALTBAR = 120;                   // s, so lange gilt ein Messwert ohne den nächsten
const LUECKE = 12;                     // wie in aufbereitung.js: länger ist eine Pause

const zahl = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const menge = (q) => zahl(q?.qty);
const meter = (q) => { const f = METER[(q?.units || '').trim().toLowerCase()]; const v = menge(q); return v == null || !f ? null : v * f; };
const kcal = (q) => { const v = menge(q); return v == null ? null : /kj/i.test(q.units || '') ? v / 4.184 : v; };

/** „2027-01-05 07:10:00 +0100“ -> { t: Sekunden, versatz: Minuten }; auch mit AM/PM. */
export function leseZeit(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ]\s*(\d{1,2}):(\d\d)(?::(\d\d))?(?:\.\d+)?\s*(?:([ap])\.?\s?m\.?)?\s*(Z|[+-]\d\d:?\d\d)?$/i.exec(String(s ?? '').trim());
  if (!m) return null;
  let std = Number(m[4]);
  if (m[7]) std = (std % 12) + (m[7].toLowerCase() === 'p' ? 12 : 0);
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], std, +m[5], +(m[6] || 0)) / 1000;
  const z = m[8];
  const versatz = !z ? -new Date(utc * 1000).getTimezoneOffset()
    : /z/i.test(z) ? 0 : (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(-2)));
  return { t: utc - versatz * 60, versatz };
}

/** Eine Reihe als sortierte [{ t, v }]; `wert` holt die Zahl aus einem Eintrag. */
const reihe = (liste, wert) => (Array.isArray(liste) ? liste : [])
  .map((e) => ({ t: leseZeit(e.date ?? e.timestamp)?.t, v: wert(e) })).filter((p) => p.t != null && p.v != null).sort((a, b) => a.t - b.t);

/** Zwischenwerte einer Reihe; aufsteigend abzufragen. */
function verlaufVon(punkte) {
  let i = 0;
  return (t) => {
    while (i + 1 < punkte.length && punkte[i + 1].t <= t) i += 1;
    const a = punkte[i]; const b = punkte[i + 1];
    if (!a) return null;
    if (t < a.t) return a.t - t <= LUECKE ? a.v : null;
    if (!b || b.t - a.t > HALTBAR) return t - a.t <= LUECKE ? a.v : null;
    return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
  };
}

function messwerte(w, von, bis, dist) {
  const puls = reihe(w.heartRateData, (e) => zahl(e.Avg) ?? zahl(e.qty));
  const watt = reihe(w.cyclingPower ?? w.runningPower, menge);
  const tritt = reihe(w.cyclingCadence, menge);
  const weg = reihe(w.walkingAndRunningDistance ?? w.cyclingDistance ?? w.swimDistance, meter);
  const strecke = (Array.isArray(w.route) ? w.route : []).map((p) => ({
    timestamp: leseZeit(p.timestamp)?.t, lat: zahl(p.latitude), lon: zahl(p.longitude), altitude: zahl(p.altitude),
    speed: p.speed >= 0 ? zahl(p.speed) : null,
  })).filter((p) => p.timestamp >= von - 1 && p.timestamp <= bis + 1 && p.lat != null && p.lon != null)
    .sort((a, b) => a.timestamp - b.timestamp).filter((p, i, alle) => !i || p.timestamp > alle[i - 1].timestamp);

  let gedeckt = 0;
  for (let i = 1; i < strecke.length; i += 1) { const d = strecke[i].timestamp - strecke[i - 1].timestamp; if (d <= LUECKE) gedeckt += d; }
  let recs;
  if (gedeckt > 0.5 * (zahl(w.duration) || bis - von)) {
    recs = strecke;
    ergaenzen(recs);
    // Apples Distanz stammt aus mehr als den Punkten; kleine Abweichungen angleichen.
    const ende = recs[recs.length - 1].distance;
    const f = dist && ende ? dist / ende : 1;
    if (f !== 1 && f > 0.9 && f < 1.1) for (const r of recs) r.distance *= f;
  } else {
    if (!puls.length && !watt.length && !weg.length) return [];
    recs = Array.from({ length: Math.min(86400, Math.floor(bis - von) + 1) }, (_, i) => ({ timestamp: von + i }));
    if (weg.length) {
      let summe = 0;
      const bisher = weg.map(({ t, v }) => { const p = { t: Math.max(t, von), v: summe }; summe += v; return p; });
      bisher.push({ t: Math.max(bis, bisher[bisher.length - 1].t + 1), v: summe });
      const d = verlaufVon(bisher);
      let letzte = 0;
      for (const r of recs) { letzte = Math.max(letzte, d(r.timestamp) ?? letzte); r.distance = letzte; }
      ergaenzen(recs);
    }
  }
  for (const [feld, punkte] of [['heart_rate', puls], ['power', watt], ['cadence', tritt]]) {
    if (!punkte.length) continue;
    const v = verlaufVon(punkte);
    for (const r of recs) r[feld] = v(r.timestamp);
  }
  return recs;
}

function training(w) {
  const von = leseZeit(w.start); const bis = leseZeit(w.end);
  if (!von || !bis || bis.t <= von.t) return null;
  const bezeichnung = [w.name, w.location].filter(Boolean).join(' ');
  const dist = meter(w.distance);
  const recs = messwerte(w, von.t, bis.t, dist);
  const [sport, sub] = sportart(bezeichnung, recs);
  const cat = kategorie(sport, sub);
  const schritte = menge(w.stepCadence);
  const dauer = zahl(w.duration);
  const bahn = meter(w.lapLength);
  return {
    record: recs,
    activity: [{ timestamp: von.t, local_timestamp: von.t + von.versatz * 60 }],
    session: [{
      start_time: von.t, timestamp: bis.t, sport, sub_sport: sub, total_elapsed_time: bis.t - von.t,
      total_timer_time: dauer && dauer <= bis.t - von.t + 2 ? dauer : null, total_distance: dist,
      total_calories: kcal(w.totalEnergy) ?? kcal(w.activeEnergyBurned),
      total_ascent: meter(w.elevationUp), total_descent: meter(w.elevationDown),
      avg_heart_rate: menge(w.heartRate?.avg) ?? menge(w.avgHeartRate), max_heart_rate: menge(w.heartRate?.max) ?? menge(w.maxHeartRate),
      // FIT zählt beim Laufen die Schritte eines Beins, Apple alle.
      avg_cadence: cat === 'run' ? (schritte && schritte / 2) : null,
      pool_length: cat === 'swim' ? bahn : null, total_cycles: menge(w.totalSwimmingStrokeCount),
    }],
    name: sport === 'generic' ? w.name || null : null,
    geraet: w.source?.name || null,
  };
}

/** @returns {object[]}  je Training ein Satz Nachrichten */
export function leseJson(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new KeineAktivitaet('die Datei ist beschädigt'); }
  const liste = d?.data?.workouts;
  if (!Array.isArray(liste)) throw new KeineAktivitaet('enthält keine Trainings');
  const out = liste.map(training).filter(Boolean);
  if (!out.length) throw new KeineAktivitaet(liste.length ? 'Trainings in unbekannter Form; in Health Auto Export „Version 2“ wählen' : 'enthält keine Trainings');
  return out;
}

/** Legt in der App „Health Auto Export“ die passende Automation an (help.healthyapps.dev, „Deep Links“). */
export function appleLink(adresse) {
  const angaben = {
    url: adresse, name: 'Trainingsplaene', datatype: 'workouts', format: 'json', exportversion: 'v2',
    includeroutes: true, includeworkoutmetadata: true, workoutsmetadatainterval: 'seconds',
    enabled: true, period: 'none', syncinterval: 'hours', syncquantity: 4, requesttimeout: 120,
    notifyonupdate: false, notifywhenrun: false,
  };
  return `com.HealthExport://automation?${Object.entries(angaben).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
