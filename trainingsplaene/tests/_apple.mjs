// _apple.mjs — Trainings in der Form von „Health Auto Export“ (JSON, Version 2),
// nach der Beschreibung des Anbieters.

const z2 = (n) => String(n).padStart(2, '0');
const AB = 60;                                             // Minuten: Wien im Winter

export function zeit(sek) {
  const d = new Date((sek + AB * 60) * 1000);
  return `${d.getUTCFullYear()}-${z2(d.getUTCMonth() + 1)}-${z2(d.getUTCDate())} ${z2(d.getUTCHours())}:${z2(d.getUTCMinutes())}:${z2(d.getUTCSeconds())} +0100`;
}
const q = (qty, units) => ({ qty, units });

/** @param {{name, start: 'YYYY-MM-DDTHH:MM', min, km, hf, route, location, mehr}} o */
export function training({ name, start, min, km = 0, hf = 140, route = km > 0, location = 'Outdoor', mehr = {} }) {
  const t0 = Date.parse(`${start}:00+01:00`) / 1000;
  const n = min * 60;
  const v = (km * 1000) / n;
  return {
    id: `${name}-${start}`, name, start: zeit(t0), end: zeit(t0 + n), duration: n, location, isIndoor: location === 'Indoor',
    source: { name: 'Apple Watch von Max', identifier: 'com.apple.health' },
    activeEnergyBurned: q(Math.round(min * 9), 'kcal'),
    heartRate: { min: q(hf - 20, 'count/min'), avg: q(hf, 'count/min'), max: q(hf + 15, 'count/min') },
    heartRateData: Array.from({ length: Math.floor(n / 5) }, (_, i) => ({ date: zeit(t0 + i * 5), Min: hf, Avg: hf + (i % 2), Max: hf + 1, units: 'count/min', source: 'Apple Watch' })),
    ...(km ? { distance: q(km, 'km') } : {}),
    ...(route ? { route: Array.from({ length: n + 1 }, (_, i) => ({
      latitude: 47 + (i * v) / 111194.93, longitude: 15.4, altitude: 400 + (i % 600) / 60, course: 0, courseAccuracy: 1,
      horizontalAccuracy: 4, verticalAccuracy: 3, timestamp: zeit(t0 + i), speed: v, speedAccuracy: 0.3,
    })) } : {}),
    ...mehr,
  };
}

export const lieferung = (...workouts) => JSON.stringify({ data: { metrics: [], workouts } });
