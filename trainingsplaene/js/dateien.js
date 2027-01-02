// dateien.js — vom Nutzer gewählte Dateien öffnen.
//
// Erkannt wird am Inhalt, nicht an der Endung: FIT, GPX, TCX, dazu ZIP (so
// liefert Garmin Connect das Original) und gzip (so liegt es im Strava-Archiv),
// auch ineinander, und JSON aus Apple Health (apple.js).

import { leseFit, KeineAktivitaet } from './fit.js';
import { leseXml } from './gpx.js';
import { leseJson } from './apple.js';
import { aufbereiten, standardname } from './aufbereitung.js';

const MAX_TIEFE = 4;

async function umformen(bytes, format) {
  const strom = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(strom).arrayBuffer());
}

/** Inhaltsverzeichnis eines ZIP: [{ name, lesen() }]. */
function zipListe(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  const grenze = Math.max(0, b.length - 22 - 0xFFFF);
  while (e >= grenze && d.getUint32(e, true) !== 0x06054B50) e -= 1;
  if (e < grenze) throw new KeineAktivitaet('das ZIP ist unvollständig');
  const anzahl = d.getUint16(e + 10, true);
  let p = d.getUint32(e + 16, true);
  const out = [];
  for (let i = 0; i < anzahl && p + 46 <= b.length && d.getUint32(p, true) === 0x02014B50; i += 1) {
    const art = d.getUint16(p + 10, true);
    const gepackt = d.getUint32(p + 20, true);
    const nl = d.getUint16(p + 28, true);
    const ort = d.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    out.push({
      name,
      async lesen() {
        const ab = ort + 30 + d.getUint16(ort + 26, true) + d.getUint16(ort + 28, true);
        const roh = b.subarray(ab, ab + gepackt);
        if (art === 0) return roh;
        if (art === 8) return umformen(roh, 'deflate-raw');
        throw new KeineAktivitaet('unbekannte ZIP-Packart');
      },
    });
  }
  return out;
}

const beginnt = (b, ...z) => z.every((x, i) => b[i] === x);

/**
 * Alles Lesbare in einer Datei, Archive aufgelöst. Ein Fehler in einem Archiv
 * beendet nicht die Suche, sondern kommt als { fehler } heraus.
 */
async function* nachrichten(name, b, tiefe = 0) {
  if (beginnt(b, 0x50, 0x4B, 3, 4)) {
    if (tiefe >= MAX_TIEFE) return;
    for (const e of zipListe(b)) {
      if (!/\.(fit|tcx|gpx|json|zip|gz)$/i.test(e.name)) continue;
      try { yield* nachrichten(e.name, await e.lesen(), tiefe + 1); }
      catch (fehler) { yield { fehler }; }
    }
    return;
  }
  if (beginnt(b, 0x1F, 0x8B)) { yield* nachrichten(name, await umformen(b, 'gzip'), tiefe); return; }
  if (b.length > 12 && String.fromCharCode(...b.subarray(8, 12)) === '.FIT') { yield { msgs: leseFit(b) }; return; }
  const anfang = new TextDecoder().decode(b.subarray(0, 400)).replace(/^\uFEFF/, '').trimStart();
  if (anfang.startsWith('<')) {
    for (const msgs of leseXml(new TextDecoder().decode(b).replace(/^\uFEFF/, '').trimStart())) yield { msgs };
    return;
  }
  if (anfang.startsWith('{')) {
    for (const msgs of leseJson(new TextDecoder().decode(b).replace(/^\uFEFF/, ''))) yield { msgs };
    return;
  }
  throw new KeineAktivitaet('kein bekanntes Format (FIT, TCX, GPX oder ZIP)');
}

/**
 * Dateien nacheinander öffnen und aufbereiten.
 * @param {Iterable<File>} dateien
 * @yields {{datei: string, akt?: {summ: object, detail: object}[], fehler?: string}}
 */
export async function* aktivitaeten(dateien) {
  for (const f of dateien) {
    let gefunden = 0;
    const fehler = [];
    try {
      for await (const n of nachrichten(f.name, new Uint8Array(await f.arrayBuffer()))) {
        try {
          if (n.fehler) throw n.fehler;
          const akt = aufbereiten(n.msgs).filter((a) => a.summ.sport !== 'transition');      // Wechselzonen sind keine Einheit
          for (const a of akt) a.summ.name ||= standardname(a.summ);
          gefunden += akt.length;
          yield { datei: f.name, akt };
        } catch (e) { fehler.push(e); }
      }
    } catch (e) { fehler.push(e); }
    // In Archiven liegt auch anderes (Schlaf, Einstellungen): nur melden, wenn gar nichts herauskam.
    for (const e of fehler) if (!(e instanceof KeineAktivitaet)) console.warn(f.name, e);
    if (!gefunden) {
      const e = fehler.length === 1 ? fehler[0] : null;
      yield { datei: f.name, fehler: e instanceof KeineAktivitaet ? e.message : e ? 'nicht lesbar' : 'enthält keine Aktivität' };
    }
  }
}
