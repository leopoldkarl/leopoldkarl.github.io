// trainingsplaene.js — Schnittstelle für /trainingspläne: Zugänge, Anmeldung
// und verschlüsselte Einträge je Athlet.
//
// Wie beim Kalender sieht der Server nur Chiffrat: was in einer Einheit oder
// Aktivität steht, weiß er nicht. Anders als dort muss er hier aber wissen,
// *wer* anfragt — jeder Athlet darf nur an seine eigenen Einträge, und nur der
// Trainer darf Zugänge anlegen und Pläne schreiben. Genau das prüft dieser
// Code; die Seite im Browser blendet bloß aus, was ohnehin abgelehnt würde.
//
// Schnittstelle (alles unter /tp):
//   GET  /status                       { eingerichtet }
//   POST /einrichten                   Trainer-Konto anlegen; nur mit API_TOKEN, nur einmal
//   GET  /salz?name=…                  { salz, iter }
//   POST /anmelden                     { name, auth, merken } -> { token, ablauf, ich }
//   POST /abmelden
//   GET  /ich                          { ich }
//   GET  /nutzer                       Trainer: alle Athleten
//   POST /nutzer                       Trainer: Zugang anlegen
//   POST /nutzer/<id>/passwort         Trainer: neues Passwort setzen
//   POST /nutzer/<id>/loeschen         Trainer: Zugang samt Daten löschen
//   GET  /a/<athlet>/eintraege?seit=n  alles, was sich seit Stand n geändert hat
//   POST /a/<athlet>/eintraege         { setze: [[art, id, daten], …], loesche: [[art, id], …] }
//   GET  /a/<athlet>/detail/<id>       Verlaufsdaten einer Aktivität
//
// Passwörter kommen hier nie an. Der Browser leitet aus dem Passwort zwei
// Schlüssel ab (js/krypto.js): einen zum Anmelden und einen, der den
// Datenschlüssel auspackt. Gespeichert ist nur der SHA-256 des ersten — wer
// die Datenbank liest, muss je geratenem Passwort die volle PBKDF2-Ableitung
// rechnen. Diese Arbeit macht der Browser, weil ein Worker im Gratis-Tarif
// nur 10 ms Rechenzeit je Anfrage hat.

const ARTEN = new Set(['plan', 'akt', 'detail', 'zu', 'erl', 'profil', 'rekorde']);
const NUR_TRAINER = new Set(['plan']);           // den Plan schreibt der Trainer

const MAX_EINTRAEGE = 50;                        // je Anfrage
const MAX_ZEICHEN = 1_500_000;                   // je Anfrage; D1: 2 MB je Wert
// Je Athlet. Die Datenbank fasst im Gratis-Tarif 500 MB und gehört auch dem
// Kalender: niemand soll sie mit einem großen Import füllen können.
const KONTINGENT = 90_000_000;
const SEITE = 300;                               // Einträge je Antwort; muss > MAX_EINTRAEGE sein
const TAG = 86_400_000;

// Fehlversuche je Viertelstunde, nach Art des Zählers
const FENSTER = 15 * 60_000;
const GRENZE = { n: 8, i: 40, g: 100 };          // Name+Adresse, Adresse, Name insgesamt

const TABELLEN = [
  `CREATE TABLE IF NOT EXISTS tp_nutzer (
     id                 TEXT PRIMARY KEY,
     name               TEXT NOT NULL UNIQUE,
     anzeige            TEXT NOT NULL,
     rolle              TEXT NOT NULL,
     salz               TEXT NOT NULL,
     iter               INTEGER NOT NULL,
     pruef              TEXT NOT NULL,
     schluessel         TEXT NOT NULL,
     schluessel_trainer TEXT,
     rev                INTEGER NOT NULL DEFAULT 0,
     belegt             INTEGER NOT NULL DEFAULT 0,
     angelegt           TEXT NOT NULL,
     zuletzt            TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS tp_sitzung (
     token  TEXT PRIMARY KEY,
     nutzer TEXT NOT NULL,
     ablauf INTEGER NOT NULL
   )`,
  // daten = NULL heißt gelöscht; die Zeile bleibt, damit andere Geräte es erfahren.
  `CREATE TABLE IF NOT EXISTS tp_eintrag (
     athlet TEXT NOT NULL,
     art    TEXT NOT NULL,
     id     TEXT NOT NULL,
     rev    INTEGER NOT NULL,
     stand  TEXT NOT NULL,
     daten  TEXT,
     PRIMARY KEY (athlet, art, id)
   )`,
  `CREATE INDEX IF NOT EXISTS tp_eintrag_rev ON tp_eintrag (athlet, rev) WHERE art <> 'detail'`,
  `CREATE TABLE IF NOT EXISTS tp_fehlversuch (
     k   TEXT PRIMARY KEY,
     n   INTEGER NOT NULL,
     bis INTEGER NOT NULL
   )`,
];

// Je Worker-Instanz einmal nachsehen, ob die Tabellen da sind. Damit genügt
// zum Einrichten ein „wrangler deploy“. Bewusst ein Schalter und kein
// gemeinsames Promise: das gehörte zu der Anfrage, die es erzeugt hat.
let tabellenDa = false;
async function tabellen(env) {
  if (tabellenDa) return;
  await env.DB.batch(TABELLEN.map((sql) => env.DB.prepare(sql)));
  tabellenDa = true;
}

/* ------------------------------------------------------------------ */
/* Hilfen                                                              */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const b64url = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));

async function hmac(geheim, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(geheim || 'ohne'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}

/** Zeitkonstanter Vergleich zweier Zeichenketten. */
function gleich(a, b) {
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

const bearer = (request) => {
  const m = /^Bearer\s+(\S+)$/i.exec((request.headers.get('Authorization') || '').trim());
  return m ? m[1] : '';
};

const geaendert = (res) => res?.meta?.changes ?? res?.changes ?? 0;

/** Bricht die Anfrage ab; `text` geht als Antwort an den Browser. */
class Abbruch extends Error {
  constructor(status, text) { super(text); this.status = status; }
}

/* ------------------------------------------------------------------ */
/* Eingaben prüfen                                                     */
/* ------------------------------------------------------------------ */

const istId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const istB64 = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && /^[A-Za-z0-9+/]+=*$/.test(v);

/** Anzeigename und dessen Vergleichsform: „Max“ und „max“ sind derselbe Zugang. */
function nutzername(v) {
  const anzeige = String(v ?? '').normalize('NFC').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{1,31}$/u.test(anzeige)) {
    throw new Abbruch(400, 'Der Nutzername braucht 2 bis 32 Zeichen: Buchstaben, Ziffern, Punkt, Binde- oder Unterstrich.');
  }
  return { anzeige, name: anzeige.toLowerCase() };
}

/** Die vier Angaben, die aus einem Passwort entstehen. */
function zugangsdaten(body) {
  const { salz, iter, auth, schluessel } = body || {};
  if (!istB64(salz, 64) || !istB64(auth, 64) || !istB64(schluessel, 400)
    || !Number.isInteger(iter) || iter < 100_000 || iter > 10_000_000) {
    throw new Abbruch(400, 'Zugangsdaten unvollständig.');
  }
  return { salz, iter, auth, schluessel };
}

async function jsonBody(request) {
  const laenge = Number(request.headers.get('Content-Length') || 0);
  if (laenge > MAX_ZEICHEN + 100_000) throw new Abbruch(413, 'Anfrage zu groß.');
  try { return await request.json(); } catch { throw new Abbruch(400, 'Kein JSON.'); }
}

/* ------------------------------------------------------------------ */
/* Anmeldung und Sitzung                                               */
/* ------------------------------------------------------------------ */

const pruefwert = (auth) => sha256(`tp-auth|${auth}`);

/**
 * Salz zu einem Namen. Für unbekannte Namen kommt ein erfundenes, aber immer
 * gleiches Salz zurück — sonst verriete die Antwort, welche Namen es gibt.
 */
async function salzFuer(env, rohname) {
  let name = '';
  try { name = nutzername(rohname).name; } catch { /* ungültig: wie unbekannt */ }
  const row = name && await env.DB.prepare('SELECT salz, iter FROM tp_nutzer WHERE name = ?1').bind(name).first();
  if (row) return { salz: row.salz, iter: row.iter };
  return { salz: b64((await hmac(env.API_TOKEN, `tp-salz|${name}`)).slice(0, 16)), iter: 600_000 };
}

async function anmelden(request, env) {
  const body = await jsonBody(request);
  if (!istB64(body?.auth, 64)) throw new Abbruch(400, 'Anmeldung unvollständig.');
  const falsch = new Abbruch(401, 'Nutzername oder Passwort falsch.');
  let name;
  try { name = nutzername(body.name).name; } catch { throw falsch; }

  const jetzt = Date.now();
  // Adressen nur als Kennwert ablegen, nicht im Klartext.
  const adresse = b64url((await hmac(env.API_TOKEN, `tp-ip|${request.headers.get('CF-Connecting-IP') || ''}`)).slice(0, 12));
  const zaehler = [`n|${adresse}|${name}`, `i|${adresse}`, `g|${name}`];
  const { results } = await env.DB.prepare(
    'SELECT k, n, bis FROM tp_fehlversuch WHERE k IN (?1, ?2, ?3) AND bis > ?4',
  ).bind(...zaehler, jetzt).all();
  const zu = results.filter((r) => r.n >= GRENZE[r.k[0]]).sort((a, b) => b.bis - a.bis)[0];
  if (zu) {
    const min = Math.max(1, Math.ceil((zu.bis - jetzt) / 60_000));
    throw new Abbruch(429, `Zu viele Fehlversuche. Bitte in ${min} ${min === 1 ? 'Minute' : 'Minuten'} noch einmal versuchen.`);
  }

  const nutzer = await env.DB.prepare(
    'SELECT id, anzeige, rolle, schluessel, pruef FROM tp_nutzer WHERE name = ?1',
  ).bind(name).first();
  const wert = await pruefwert(body.auth);
  if (!nutzer || !gleich(nutzer.pruef, wert)) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM tp_fehlversuch WHERE bis <= ?1').bind(jetzt),
      ...zaehler.map((k) => env.DB.prepare(
        `INSERT INTO tp_fehlversuch (k, n, bis) VALUES (?1, 1, ?2)
         ON CONFLICT (k) DO UPDATE SET n = n + 1`,
      ).bind(k, jetzt + FENSTER)),
    ]);
    throw falsch;
  }

  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const ablauf = jetzt + (body.merken ? 180 * TAG : TAG);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM tp_sitzung WHERE ablauf <= ?1').bind(jetzt),
    env.DB.prepare('DELETE FROM tp_fehlversuch WHERE k = ?1').bind(zaehler[0]),
    env.DB.prepare('INSERT INTO tp_sitzung (token, nutzer, ablauf) VALUES (?1, ?2, ?3)').bind(await sha256(token), nutzer.id, ablauf),
    env.DB.prepare('UPDATE tp_nutzer SET zuletzt = ?2 WHERE id = ?1').bind(nutzer.id, new Date(jetzt).toISOString()),
  ]);
  return { token, ablauf, ich: oeffentlich(nutzer) };
}

/** Angemeldeter Nutzer zu dieser Anfrage; wirft 401, wenn es keinen gibt. */
async function wer(request, env) {
  const token = bearer(request);
  const row = token && await env.DB.prepare(
    `SELECT n.id, n.anzeige, n.rolle, n.schluessel, s.token
       FROM tp_sitzung s JOIN tp_nutzer n ON n.id = s.nutzer
      WHERE s.token = ?1 AND s.ablauf > ?2`,
  ).bind(await sha256(token), Date.now()).first();
  if (!row) throw new Abbruch(401, 'Nicht angemeldet.');
  return row;
}

const oeffentlich = (n) => ({ id: n.id, anzeige: n.anzeige, rolle: n.rolle, schluessel: n.schluessel });

function nurTrainer(ich) {
  if (ich.rolle !== 'trainer') throw new Abbruch(403, 'Das darf nur der Trainer.');
}

/* ------------------------------------------------------------------ */
/* Zugänge                                                             */
/* ------------------------------------------------------------------ */

/** Das eine Trainer-Konto. Ausweis ist das API_TOKEN des Kalenders. */
async function einrichten(request, env) {
  if (!env.API_TOKEN || !gleich(bearer(request), env.API_TOKEN)) throw new Abbruch(401, 'Das Token wird abgelehnt.');
  const body = await jsonBody(request);
  if (!istId(body?.id)) throw new Abbruch(400, 'Kennung fehlt.');
  const { anzeige, name } = nutzername(body.name);
  const z = zugangsdaten(body);
  const res = await env.DB.prepare(
    `INSERT INTO tp_nutzer (id, name, anzeige, rolle, salz, iter, pruef, schluessel, angelegt)
     SELECT ?1, ?2, ?3, 'trainer', ?4, ?5, ?6, ?7, ?8
      WHERE NOT EXISTS (SELECT 1 FROM tp_nutzer WHERE rolle = 'trainer')
     ON CONFLICT DO NOTHING`,
  ).bind(body.id, name, anzeige, z.salz, z.iter, await pruefwert(z.auth), z.schluessel, new Date().toISOString()).run();
  if (!geaendert(res)) throw new Abbruch(409, 'Es gibt schon ein Trainer-Konto.');
  return { ok: true };
}

async function nutzerListe(env) {
  const { results } = await env.DB.prepare(
    `SELECT id, anzeige, schluessel_trainer AS schluesselTrainer, angelegt, zuletzt, belegt
       FROM tp_nutzer WHERE rolle = 'athlet' ORDER BY name`,
  ).all();
  return { nutzer: results, kontingent: KONTINGENT };
}

async function nutzerAnlegen(request, env) {
  const body = await jsonBody(request);
  if (!istId(body?.id)) throw new Abbruch(400, 'Kennung fehlt.');
  const { anzeige, name } = nutzername(body.name);
  const z = zugangsdaten(body);
  if (!istB64(body.schluesselTrainer, 400)) throw new Abbruch(400, 'Trainer-Schlüssel fehlt.');
  const angelegt = new Date().toISOString();
  const res = await env.DB.prepare(
    `INSERT INTO tp_nutzer (id, name, anzeige, rolle, salz, iter, pruef, schluessel, schluessel_trainer, angelegt)
     VALUES (?1, ?2, ?3, 'athlet', ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT DO NOTHING`,
  ).bind(body.id, name, anzeige, z.salz, z.iter, await pruefwert(z.auth), z.schluessel, body.schluesselTrainer, angelegt).run();
  if (!geaendert(res)) throw new Abbruch(409, 'Diesen Nutzernamen gibt es schon.');
  return { nutzer: { id: body.id, anzeige, schluesselTrainer: body.schluesselTrainer, angelegt, zuletzt: null, belegt: 0 } };
}

/** Neues Passwort: gleiche Daten, neu verpackter Schlüssel; überall abmelden. */
async function passwortSetzen(request, env, ich, id) {
  const z = zugangsdaten(await jsonBody(request));
  const [res] = await env.DB.batch([
    env.DB.prepare('UPDATE tp_nutzer SET salz = ?2, iter = ?3, pruef = ?4, schluessel = ?5 WHERE id = ?1')
      .bind(id, z.salz, z.iter, await pruefwert(z.auth), z.schluessel),
    env.DB.prepare('DELETE FROM tp_sitzung WHERE nutzer = ?1 AND token <> ?2').bind(id, ich.token),
  ]);
  if (!geaendert(res)) throw new Abbruch(404, 'Diesen Zugang gibt es nicht.');
  return { ok: true };
}

async function nutzerLoeschen(env, id) {
  const n = await env.DB.prepare('SELECT rolle FROM tp_nutzer WHERE id = ?1').bind(id).first();
  if (!n || n.rolle !== 'athlet') throw new Abbruch(404, 'Diesen Zugang gibt es nicht.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM tp_sitzung WHERE nutzer = ?1').bind(id),
    env.DB.prepare('DELETE FROM tp_eintrag WHERE athlet = ?1').bind(id),
    env.DB.prepare("DELETE FROM tp_nutzer WHERE id = ?1 AND rolle = 'athlet'").bind(id),
  ]);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Einträge                                                            */
/* ------------------------------------------------------------------ */

/**
 * Alles seit Stand `seit`, in Seiten. Jede Schreibanfrage hebt den Stand des
 * Athleten um eins; ihre Einträge (höchstens MAX_EINTRAEGE) tragen ihn. Eine
 * Seite endet deshalb immer an einer Standgrenze, nie mitten in einer Anfrage.
 */
async function eintraegeLesen(env, athlet, seit) {
  const [kopf, liste] = await env.DB.batch([
    env.DB.prepare('SELECT rev FROM tp_nutzer WHERE id = ?1').bind(athlet),
    env.DB.prepare(
      `SELECT art, id, rev, daten FROM tp_eintrag
        WHERE athlet = ?1 AND rev > ?2 AND art <> 'detail' AND (daten IS NOT NULL OR ?2 > 0)
        ORDER BY rev LIMIT ?3`,
    ).bind(athlet, seit, SEITE + 1),
  ]);
  let rows = liste.results;
  let rev = kopf.results[0].rev;
  const weiter = rows.length > SEITE;
  if (weiter) {
    const rest = rows[rows.length - 1].rev;
    rows = rows.filter((r) => r.rev < rest);
    rev = rows[rows.length - 1].rev;
  }
  return { rev, weiter, eintraege: rows.map((r) => [r.art, r.id, r.daten]) };
}

async function eintraegeSchreiben(request, env, ich, athlet, belegt) {
  const body = await jsonBody(request);
  const setze = Array.isArray(body?.setze) ? body.setze : [];
  const loesche = Array.isArray(body?.loesche) ? body.loesche : [];
  const alle = [...setze, ...loesche.map(([art, id]) => [art, id, null])];
  if (!alle.length || alle.length > MAX_EINTRAEGE) throw new Abbruch(400, `1 bis ${MAX_EINTRAEGE} Einträge je Anfrage.`);
  let zeichen = 0;
  for (const [i, [art, id, daten]] of alle.entries()) {
    if (!ARTEN.has(art) || !istId(id)) throw new Abbruch(400, 'Unbekannter Eintrag.');
    if (i < setze.length && (typeof daten !== 'string' || !daten)) throw new Abbruch(400, 'Eintrag ohne Daten.');
    if (NUR_TRAINER.has(art) && ich.rolle !== 'trainer') throw new Abbruch(403, 'Den Plan schreibt der Trainer.');
    zeichen += daten ? daten.length : 0;
  }
  if (zeichen > MAX_ZEICHEN) throw new Abbruch(413, 'Zu viele Daten in einer Anfrage.');
  if (zeichen && belegt + zeichen > KONTINGENT) throw new Abbruch(413, 'Der Speicherplatz dieses Zugangs ist voll.');

  // Alles in einer Transaktion: neuer Stand und belegter Platz, dann die
  // Einträge mit diesem Stand. json_each macht aus der Liste eine Tabelle;
  // CROSS JOIN hält SQLite an, von ihr auszugehen und nicht vom ganzen Bestand.
  const neu = JSON.stringify(alle);
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE tp_nutzer
          SET rev = rev + 1,
              belegt = belegt + ?2 - (
                SELECT COALESCE(SUM(LENGTH(t.daten)), 0)
                  FROM json_each(?3) AS e
                 CROSS JOIN tp_eintrag AS t ON t.athlet = ?1
                   AND t.art = json_extract(e.value, '$[0]')
                   AND t.id = json_extract(e.value, '$[1]'))
        WHERE id = ?1`,
    ).bind(athlet, zeichen, neu),
    env.DB.prepare(
      `INSERT INTO tp_eintrag (athlet, art, id, rev, stand, daten)
       SELECT ?1, json_extract(e.value, '$[0]'), json_extract(e.value, '$[1]'),
              (SELECT rev FROM tp_nutzer WHERE id = ?1), ?2, json_extract(e.value, '$[2]')
         FROM json_each(?3) AS e WHERE true
       ON CONFLICT (athlet, art, id) DO UPDATE
         SET rev = excluded.rev, stand = excluded.stand, daten = excluded.daten`,
    ).bind(athlet, new Date().toISOString(), neu),
    env.DB.prepare('SELECT rev FROM tp_nutzer WHERE id = ?1').bind(athlet),
  ]);
  return { rev: res[2].results[0].rev };
}

async function detailLesen(env, athlet, id) {
  const row = await env.DB.prepare(
    "SELECT daten FROM tp_eintrag WHERE athlet = ?1 AND art = 'detail' AND id = ?2",
  ).bind(athlet, id).first();
  if (!row || !row.daten) throw new Abbruch(404, 'Keine Verlaufsdaten vorhanden.');
  return { daten: row.daten };
}

/* ------------------------------------------------------------------ */
/* Verteiler                                                           */
/* ------------------------------------------------------------------ */

async function verteile(request, env, url) {
  const pfad = url.pathname.slice('/tp'.length);
  const weg = `${request.method} ${pfad}`;

  if (weg === 'GET /status') {
    const row = await env.DB.prepare("SELECT 1 AS da FROM tp_nutzer WHERE rolle = 'trainer'").first();
    return { eingerichtet: !!row };
  }
  if (weg === 'POST /einrichten') return einrichten(request, env);
  if (weg === 'GET /salz') return salzFuer(env, url.searchParams.get('name'));
  if (weg === 'POST /anmelden') return anmelden(request, env);

  // Ab hier nur noch angemeldet.
  const ich = await wer(request, env);
  if (weg === 'GET /ich') {
    await env.DB.prepare('UPDATE tp_nutzer SET zuletzt = ?2 WHERE id = ?1').bind(ich.id, new Date().toISOString()).run();
    return { ich: oeffentlich(ich) };
  }
  if (weg === 'POST /abmelden') {
    await env.DB.prepare('DELETE FROM tp_sitzung WHERE token = ?1').bind(ich.token).run();
    return { ok: true };
  }

  if (pfad === '/nutzer' || pfad.startsWith('/nutzer/')) {
    nurTrainer(ich);
    if (weg === 'GET /nutzer') return nutzerListe(env);
    if (weg === 'POST /nutzer') return nutzerAnlegen(request, env);
    const m = /^\/nutzer\/([A-Za-z0-9_-]{1,64})\/(passwort|loeschen)$/.exec(pfad);
    if (m && request.method === 'POST') {
      return m[2] === 'passwort' ? passwortSetzen(request, env, ich, m[1]) : nutzerLoeschen(env, m[1]);
    }
  }

  const a = /^\/a\/([A-Za-z0-9_-]{1,64})\/(eintraege|detail\/([A-Za-z0-9_-]{1,64}))$/.exec(pfad);
  if (a) {
    const athlet = a[1];
    // Fremde und unbekannte Kennungen gleich beantworten.
    if (ich.rolle !== 'trainer' && ich.id !== athlet) throw new Abbruch(403, 'Kein Zugriff.');
    const n = await env.DB.prepare("SELECT belegt FROM tp_nutzer WHERE id = ?1 AND rolle = 'athlet'").bind(athlet).first();
    if (!n) throw new Abbruch(404, 'Diesen Zugang gibt es nicht.');
    if (a[3] && request.method === 'GET') return detailLesen(env, athlet, a[3]);
    if (!a[3] && request.method === 'GET') {
      const seit = Number(url.searchParams.get('seit') || 0);
      if (!Number.isInteger(seit) || seit < 0) throw new Abbruch(400, 'seit ist keine Zahl ≥ 0.');
      return eintraegeLesen(env, athlet, seit);
    }
    if (!a[3] && request.method === 'POST') return eintraegeSchreiben(request, env, ich, athlet, n.belegt);
  }
  throw new Abbruch(404, 'Unbekannter Pfad.');
}

/**
 * @param {Request} request
 * @param {{DB: D1Database, API_TOKEN: string}} env
 * @param {URL} url
 * @param {(status: number, body: object) => Response} json  Antwort samt CORS-Kopf
 */
export async function trainingsplaene(request, env, url, json) {
  try {
    await tabellen(env);
    return json(200, await verteile(request, env, url));
  } catch (e) {
    if (e instanceof Abbruch) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: 'Fehler auf dem Server.' });
  }
}
