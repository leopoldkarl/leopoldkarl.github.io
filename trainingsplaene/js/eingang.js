// eingang.js — Aktivitäten, die Geräte von selbst schicken.
//
// Das Gerät wirft die Datei beim Server ein. Der verschließt sie mit einem
// öffentlichen Schlüssel und legt sie ab; aufbereitet wird sie hier, sobald der
// Athlet oder der Trainer die Seite öffnet. Zwei Einträge im Profil:
//
//   profil/automatik   { einwurf, privat }   Adresse und Schlüssel zum Öffnen
//   profil/geloescht   { liste }             Gelöschtes, das nicht wiederkommen
//                                            soll: [{ ts, elapsed }]

import { SERVER } from './config.js';
import { anfrage } from './api.js';
import { neuerEinwurf, oeffnen } from './krypto.js';
import { uebernehmen } from './uebernehmen.js';

const JE_RUNDE = 10;                   // Lieferungen, die zugleich im Speicher liegen …
const TEILE_JE_RUNDE = 12;             // … und wie viele Teile (je rund 1 MB) höchstens
const MERKEN = 200;                    // gelöschte Aktivitäten

const pfad = (b) => `/a/${b.athlet.id}/eingang`;
const sende = (b, daten) => anfrage(pfad(b), { token: b.token, daten });

export const automatik = (b) => b.werte.profil.get('automatik') || null;
export const adresse = (b) => `${SERVER}/tp/eingang/${automatik(b).einwurf}`;

/** @returns {Promise<{einwurf: {angelegt, gemeldet, geliefert, hinweis}|null, liste: {id, teile, zeit, unlesbar}[]}>} */
export const stand = (b) => anfrage(pfad(b), { token: b.token });

/** Neue Adresse; eine bisherige gilt dann nicht mehr. */
export async function einschalten(b) {
  const { geheim, server } = await neuerEinwurf();
  // Zuerst der Schlüssel: ohne ihn wäre unlesbar, was danach ankommt.
  await b.speichern([['profil', 'automatik', geheim]]);
  await sende(b, { einwurf: server });
}

export async function ausschalten(b) {
  await sende(b, { einwurf: null });
  await b.speichern([], [['profil', 'automatik']]);
}

/** Beim Löschen mitzuspeichern, damit das Gerät die Aktivität nicht wiederbringt. */
export function nieWieder(b, a) {
  if (!automatik(b)) return [];
  const liste = [...(b.werte.profil.get('geloescht')?.liste || []), { ts: a.ts, elapsed: a.elapsed || a.moving || 0 }];
  return [['profil', 'geloescht', { liste: liste.slice(-MERKEN) }]];
}

/** Inhalt einer Lieferung; null, wenn sie inzwischen ein anderes Gerät abgeholt hat. */
export async function lade(b, { id, teile }) {
  let text = '';
  try {
    for (let i = 0; i < teile; i += 1) text += (await anfrage(`${pfad(b)}/${id}/${i}`, { token: b.token })).daten;
  } catch (e) { if (e.status === 404) return null; throw e; }
  return oeffnen(automatik(b).privat, text, `tp1|eingang|${b.athlet.id}|${id}`);
}

export const verwirf = (b, id) => sende(b, { fertig: [id] });

const unterwegs = new WeakSet();

/**
 * Alles abholen und übernehmen. Was sich nicht lesen lässt, bleibt liegen und
 * ist danach als unlesbar gekennzeichnet.
 * @returns {Promise<{neu: object[], fehler: [string, string][]}|null>}  null: nichts zu tun
 */
export async function abholen(b) {
  if (!b.eingang || !automatik(b) || unterwegs.has(b)) return null;
  unterwegs.add(b);
  const neu = [];
  const fehler = [];
  try {
    const offen = (await stand(b)).liste.filter((x) => !x.unlesbar);
    while (offen.length) {
      const runde = [offen.shift()];
      let teile = runde[0].teile;
      while (offen.length && runde.length < JE_RUNDE && teile + offen[0].teile <= TEILE_JE_RUNDE) { teile += offen[0].teile; runde.push(offen.shift()); }
      const dateien = [];
      const kaputt = [];
      for (const l of runde) {
        try {
          const bytes = await lade(b, l);
          if (bytes) dateien.push(new File([bytes], l.id));
        } catch (e) {
          if (e.status !== undefined) throw e;              // Netz oder Server: nächstes Mal wieder
          kaputt.push([l.id, 'lässt sich nicht öffnen']);
        }
      }
      const r = await uebernehmen(b, dateien, { nie: b.werte.profil.get('geloescht')?.liste });
      neu.push(...r.neu);
      if (r.problem) throw r.problem;
      kaputt.push(...r.fehler);
      const unlesbar = kaputt.map(([id]) => id);
      await sende(b, { fertig: runde.map((l) => l.id).filter((id) => !unlesbar.includes(id)), unlesbar });
      fehler.push(...kaputt);
    }
    b.eingang = 0;
  } finally { unterwegs.delete(b); }
  return { neu, fehler };
}
