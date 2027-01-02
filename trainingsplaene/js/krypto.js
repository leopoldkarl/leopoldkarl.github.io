// krypto.js — Schlüssel und Verschlüsselung für /trainingspläne.
//
// Jeder Athlet hat einen zufälligen Datenschlüssel (AES-256-GCM). Mit ihm sind
// Plan, Aktivitäten und Verknüpfungen verschlüsselt; der Server sieht nur
// Chiffrat (Ausnahme: Posteingang, siehe unten). Der Datenschlüssel selbst
// liegt zweimal verpackt auf dem Server:
//
//   schluessel          verpackt mit dem Passwort des Athleten
//   schluesselTrainer   verpackt mit dem Trainerschlüssel
//
// und der Trainerschlüssel wiederum mit dem Passwort des Trainers. Deshalb
// kann der Trainer alle Pläne lesen und jedem Athleten ein neues Passwort
// geben, ohne dass etwas neu verschlüsselt werden muss — und ein Athlet kommt
// mit seinem Passwort nur an das Eigene.
//
// Aus dem Passwort entstehen per PBKDF2-SHA256 (600 000 Runden) und HKDF zwei
// unabhängige Schlüssel: `auth` weist beim Server aus, `kek` packt aus und
// verlässt den Browser nie. Aus dem einen folgt nichts über den anderen.

import { toB64, fromB64, randomBytes } from '../../kalender/js/crypto.js';

export const ITER = 600000;
const IV = 12;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const neuesSalz = () => toB64(randomBytes(16));
export const neuerSchluessel = () => randomBytes(32);
export const neueKennung = () => [...randomBytes(9)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Rohschlüssel -> CryptoKey, der sich benutzen, aber nicht mehr auslesen lässt. */
export const alsSchluessel = (roh) => crypto.subtle.importKey('raw', roh, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** @returns {Promise<{auth: string, kek: CryptoKey}>} */
export async function ableiten(passwort, salz, iter = ITER) {
  const basis = await crypto.subtle.importKey('raw', enc.encode(passwort.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const haupt = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(salz), iterations: iter }, basis, 256);
  const hkdf = await crypto.subtle.importKey('raw', haupt, 'HKDF', false, ['deriveBits']);
  const teil = (info) => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(info) }, hkdf, 256);
  return { auth: toB64(new Uint8Array(await teil('tp1|auth'))), kek: await alsSchluessel(await teil('tp1|kek')) };
}

/* ------------------------------------------------------------------ */
/* Bytes und Objekte                                                   */
/* ------------------------------------------------------------------ */

// `bindung` geht als Associated Data ein: ein Chiffrat gilt nur an der Stelle,
// für die es erzeugt wurde, und lässt sich nicht unbemerkt woanders einsetzen.

async function zu(schluessel, bytes, bindung) {
  const iv = randomBytes(IV);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(bindung) }, schluessel, bytes));
  const out = new Uint8Array(IV + ct.length);
  out.set(iv);
  out.set(ct, IV);
  return toB64(out);
}

async function auf(schluessel, text, bindung) {
  const b = fromB64(text);
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b.subarray(0, IV), additionalData: enc.encode(bindung) }, schluessel, b.subarray(IV)));
}

const verpackung = (nutzerId, fuer) => `tp1|schluessel|${nutzerId}|${fuer}`;

/** @param {'selbst'|'trainer'} fuer */
export const verpacken = (kek, roh, nutzerId, fuer) => zu(kek, roh, verpackung(nutzerId, fuer));
export const auspacken = (kek, text, nutzerId, fuer) => auf(kek, text, verpackung(nutzerId, fuer));

async function strom(bytes, umformer) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(umformer)).arrayBuffer());
}

/** Objekt -> Chiffrat (Base64). Ab ein paar hundert Byte vorher gepackt. */
export async function verschluesseln(schluessel, wert, bindung) {
  let klar = enc.encode(JSON.stringify(wert));
  let gepackt = 0;
  if (klar.length > 500) { klar = await strom(klar, new CompressionStream('gzip')); gepackt = 1; }
  const voll = new Uint8Array(1 + klar.length);
  voll[0] = gepackt;
  voll.set(klar, 1);
  return zu(schluessel, voll, bindung);
}

export async function entschluesseln(schluessel, text, bindung) {
  const voll = await auf(schluessel, text, bindung);
  let klar = voll.subarray(1);
  if (voll[0] === 1) klar = await strom(klar, new DecompressionStream('gzip'));
  return JSON.parse(dec.decode(klar));
}

/* ------------------------------------------------------------------ */
/* Posteingang                                                         */
/* ------------------------------------------------------------------ */

// Was Geräte von selbst schicken, versiegelt der Server mit dem öffentlichen
// Schlüssel (versiegeln() in kalender/worker/src/trainingsplaene.js). Der
// private liegt als Eintrag `profil/automatik` beim Athleten, verschlüsselt wie
// alles andere.

const KURVE = { name: 'ECDH', namedCurve: 'P-256' };
const PUNKT = 65;                                         // Länge eines öffentlichen Schlüssels

const sha256hex = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** @returns {Promise<{geheim: {einwurf: string, privat: string}, server: {hash: string, pub: string}}>} */
export async function neuerEinwurf() {
  const paar = await crypto.subtle.generateKey(KURVE, true, ['deriveBits']);
  const einwurf = toB64(randomBytes(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return {
    geheim: { einwurf, privat: toB64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', paar.privateKey))) },
    server: { hash: await sha256hex(`tp-einwurf|${einwurf}`), pub: toB64(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey))) },
  };
}

/** Eine Lieferung öffnen -> Bytes der eingeworfenen Datei. */
export async function oeffnen(privat, text, bindung) {
  const b = fromB64(text);
  const absender = b.subarray(0, PUNKT);
  const meiner = await crypto.subtle.importKey('pkcs8', fromB64(privat), KURVE, false, ['deriveBits']);
  const geteilt = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', absender, KURVE, false, []) }, meiner, 256);
  const k = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: absender, info: enc.encode('tp1|eingang') },
    await crypto.subtle.importKey('raw', geteilt, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
  );
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b.subarray(PUNKT, PUNKT + IV), additionalData: enc.encode(bindung) }, k, b.subarray(PUNKT + IV)));
}

/* ------------------------------------------------------------------ */
/* Zugangsdaten                                                        */
/* ------------------------------------------------------------------ */

/**
 * Alles, was der Server zu einem (neuen) Passwort braucht.
 * @param {Uint8Array} roh  Datenschlüssel des Athleten bzw. Trainerschlüssel
 */
export async function zugangsdaten(passwort, roh, nutzerId) {
  const salz = neuesSalz();
  const { auth, kek } = await ableiten(passwort, salz, ITER);
  return { salz, iter: ITER, auth, schluessel: await verpacken(kek, roh, nutzerId, 'selbst') };
}

/**
 * Passwortvorschlag: 12 Zeichen in Dreiergruppen ohne verwechselbare
 * (0/o, 1/l/i), also 31^12 ≈ 2^59 Möglichkeiten und am Handy tippbar.
 */
export function passwortVorschlag() {
  const zeichen = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  while (out.length < 12) {
    // Werte über dem größten Vielfachen verwerfen, sonst wären manche Zeichen häufiger.
    for (const b of randomBytes(24)) if (b < 248 && out.length < 12) out += zeichen[b % 31];
  }
  return out.match(/.{3}/g).join('-');
}
