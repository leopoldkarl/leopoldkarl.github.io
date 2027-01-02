// uebernehmen.js — gelesene Aktivitäten in den Bestand aufnehmen, ohne
// Doppelte. Für das Hochladen von Hand und für den Posteingang.

import { aktivitaeten } from './dateien.js';
import { tagKurz } from './teile.js';

const JE_PAKET = 10;

const ende = (a) => a.ts + (a.elapsed || a.moving || 0);

/** Schon vorhanden: gleicher Start oder mehr als zur Hälfte zur selben Zeit. */
export function doppelt(a, vorhandene) {
  return vorhandene.find((b) => {
    if (a.ts === b.ts) return true;
    const gemeinsam = Math.min(ende(a), ende(b)) - Math.max(a.ts, b.ts);
    return gemeinsam > 0.5 * Math.min(ende(a) - a.ts, ende(b) - b.ts) && gemeinsam > 0;
  }) || null;
}

/**
 * Dieselbe Aktivität, aber aus einer besseren Quelle: bringt Strecke, Puls,
 * Leistung oder Sätze mit, die bisher fehlen, und verliert nichts davon.
 */
export function besser(neu, alt) {
  const hat = (a) => [a.gps, a.hr_avg, a.pw_avg, a.sets].map(Boolean);
  const n = hat(neu); const v = hat(alt);
  const laenge = (a) => ende(a) - a.ts;
  return neu.cat === alt.cat && Math.abs(laenge(neu) - laenge(alt)) < 0.2 * laenge(alt)
    && v.every((x, i) => !x || n[i]) && n.some((x, i) => x && !v[i]);
}

function freieKennung(id, belegt) {
  let k = id;
  for (let n = 2; belegt.has(k); n += 1) k = `${id}-${n}`;
  return k;
}

/**
 * @param {import('./bestand.js').Bestand} bestand
 * @param {File[]} dateien
 * @param {{abbruch?: () => boolean, fortschritt?: (gelesen: number) => void, nie?: object[]}} [o]
 *        nie: Aktivitäten, die nicht wiederkommen sollen, weil sie gelöscht wurden
 * @returns {Promise<{neu: object[], schonDa: [string, string][], fehler: [string, string][], problem: Error|null}>}
 *          fehler: [Dateiname, Grund]; problem: beim Speichern, der Rest wurde nicht gelesen
 */
export async function uebernehmen(bestand, dateien, { abbruch = () => false, fortschritt = () => {}, nie = [] } = {}) {
  const vorhanden = [...bestand.werte.akt].map(([id, a]) => ({ ...a, id }));
  const belegt = new Set(vorhanden.map((a) => a.id));
  const neu = [];
  const schonDa = [];
  const fehler = [];
  let gelesen = 0;
  let paket = [];
  let problem = null;
  const sichere = async () => {
    if (!paket.length) return;
    const p = paket;
    paket = [];
    await bestand.speichern(p.flatMap(({ summ, detail }) => [['akt', summ.id, summ], ['detail', summ.id, detail]]));
    neu.push(...p.map((x) => x.summ));
  };
  try {
    for await (const r of aktivitaeten(dateien)) {
      if (abbruch()) break;
      if (r.fehler) { fehler.push([r.datei, r.fehler]); continue; }
      for (const a of r.akt) {
        gelesen += 1;
        if (doppelt(a.summ, nie)) continue;
        const alt = doppelt(a.summ, vorhanden);
        if (alt && !besser(a.summ, alt)) {
          schonDa.push([`${a.summ.name}, ${tagKurz(a.summ.start.slice(0, 10))}`, alt.ts === a.summ.ts ? 'ist schon da' : `überschneidet sich mit „${alt.name}“`]);
          continue;
        }
        // Die bessere Fassung nimmt den Platz der alten ein, samt Verknüpfung.
        a.summ.id = alt ? alt.id : freieKennung(a.summ.id, belegt);
        a.detail.id = a.summ.id;
        belegt.add(a.summ.id);
        if (alt) vorhanden.splice(vorhanden.indexOf(alt), 1);
        vorhanden.push(a.summ);
        paket.push(a);
      }
      fortschritt(gelesen);
      if (paket.length >= JE_PAKET) await sichere();
    }
    if (!abbruch()) await sichere();
  } catch (e) { problem = e; }
  return { neu, schonDa, fehler, problem };
}
