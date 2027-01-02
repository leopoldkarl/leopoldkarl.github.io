// sitzung.js — Anmelden, Abmelden, auf diesem Gerät gemerkte Anmeldung.
//
// Gemerkt werden Token und Datenschlüssel in IndexedDB; der Schlüssel liegt
// dort als nicht auslesbarer CryptoKey (wie bei /training und /kalender). Das
// Passwort selbst wird nie gespeichert.

import { anfrage, Hinweis } from './api.js';
import * as K from './krypto.js';

const DB = 'trainingsplaene';

async function idb(modus, fn) {
  const db = await new Promise((ok, fehler) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('sitzung');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fehler(r.error);
  });
  try {
    return await new Promise((ok, fehler) => {
      const tx = db.transaction('sitzung', modus);
      const r = fn(tx.objectStore('sitzung'));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = () => fehler(tx.error);
    });
  } finally { db.close(); }
}

/** @returns {Promise<{token: string, ablauf: number, ich: object, schluessel: CryptoKey}|null>} */
export async function gemerkte() {
  try {
    const s = await idb('readonly', (o) => o.get('ich'));
    return s && s.ablauf > Date.now() ? s : null;
  } catch { return null; }                                // z. B. privater Modus
}

const merke = (s) => idb('readwrite', (o) => o.put(s, 'ich')).catch(() => {});
export const vergiss = () => idb('readwrite', (o) => o.delete('ich')).catch(() => {});

export async function anmelden(name, passwort, merken) {
  const { salz, iter } = await anfrage(`/salz?name=${encodeURIComponent(name)}`);
  const { auth, kek } = await K.ableiten(passwort, salz, iter);
  const { token, ablauf, ich } = await anfrage('/anmelden', { daten: { name, auth, merken } });
  const roh = await K.auspacken(kek, ich.schluessel, ich.id, 'selbst');
  const sitzung = { token, ablauf, ich: { id: ich.id, anzeige: ich.anzeige, rolle: ich.rolle }, schluessel: await K.alsSchluessel(roh) };
  if (merken) await merke(sitzung); else await vergiss();
  return sitzung;
}

export async function abmelden(sitzung) {
  await vergiss();
  // Ohne Netz bleibt die Sitzung auf dem Server bis zum Ablauf bestehen; der
  // Schlüssel ist hier trotzdem weg.
  await anfrage('/abmelden', { token: sitzung.token, daten: {} }).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Nur Trainer                                                         */
/* ------------------------------------------------------------------ */

/** Das Trainer-Konto anlegen; `ausweis` ist das Token des Kalender-Workers. */
export async function einrichten(ausweis, name, passwort) {
  const id = K.neueKennung();
  const daten = { id, name, ...(await K.zugangsdaten(passwort, K.neuerSchluessel(), id)) };
  await anfrage('/einrichten', { token: ausweis, daten });
}

export async function zugangAnlegen(sitzung, name, passwort) {
  const id = K.neueKennung();
  const roh = K.neuerSchluessel();
  const daten = {
    id, name, ...(await K.zugangsdaten(passwort, roh, id)),
    schluesselTrainer: await K.verpacken(sitzung.schluessel, roh, id, 'trainer'),
  };
  return (await anfrage('/nutzer', { token: sitzung.token, daten })).nutzer;
}

const datenschluessel = (sitzung, athlet) => K.auspacken(sitzung.schluessel, athlet.schluesselTrainer, athlet.id, 'trainer');

export async function neuesPasswort(sitzung, athlet, passwort) {
  const daten = await K.zugangsdaten(passwort, await datenschluessel(sitzung, athlet), athlet.id);
  await anfrage(`/nutzer/${athlet.id}/passwort`, { token: sitzung.token, daten });
}

export const zugangLoeschen = (sitzung, athlet) => anfrage(`/nutzer/${athlet.id}/loeschen`, { token: sitzung.token, daten: {} });

/**
 * Eigenes Passwort des Trainers. Das alte muss noch einmal her: der
 * Trainerschlüssel liegt hier nur als nicht auslesbares Objekt, zum Umpacken
 * braucht es ihn roh.
 */
export async function eigenesPasswort(sitzung, name, alt, neu) {
  const { salz, iter } = await anfrage(`/salz?name=${encodeURIComponent(name)}`);
  const { kek } = await K.ableiten(alt, salz, iter);
  const { ich } = await anfrage('/ich', { token: sitzung.token });
  let roh;
  try { roh = await K.auspacken(kek, ich.schluessel, ich.id, 'selbst'); } catch { throw new Hinweis('Das bisherige Passwort stimmt nicht.'); }
  await anfrage(`/nutzer/${ich.id}/passwort`, { token: sitzung.token, daten: await K.zugangsdaten(neu, roh, ich.id) });
}

/** Schlüssel zu den Daten eines Athleten, für die laufende Sitzung. */
export const schluesselFuer = async (sitzung, athlet) => (sitzung.ich.rolle === 'trainer'
  ? K.alsSchluessel(await datenschluessel(sitzung, athlet)) : sitzung.schluessel);
