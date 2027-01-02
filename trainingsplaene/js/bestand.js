// bestand.js — alle Daten eines Athleten: laden, ändern, nachsehen.
//
// Einträge sind einzeln verschlüsselt und haben eine Art:
//   plan     geplante Einheit   { tag, sport, titel, min, km, int, text, pos, uebungen }
//   akt      Aktivität          Kennzahlen wie im Index von /training
//   detail   Verlaufsdaten dazu; kommen erst, wenn man die Aktivität öffnet
//   zu       Verknüpfung von Hand, je Aktivität: { e: Einheit | null }
//   erl      von Hand erledigt, je Einheit: { min, km, uebungen }; was fehlt, war
//            wie geplant. Bei einer Aktivität ohne Einheit nur { uebungen }
//   profil   main: Schwellenwerte; automatik, geloescht: siehe eingang.js
//   rekorde  eigene Bestleistungen, verworfene Werte, Ziele
//
// Geändert wird zuerst hier und dann auf dem Server; lehnt der ab oder fehlt
// das Netz, wird die Änderung zurückgenommen. Wer zuletzt schreibt, gewinnt —
// je Eintrag, nicht für den ganzen Plan.

import { anfrage } from './api.js';
import { verschluesseln, entschluesseln } from './krypto.js';

const PAKET_ZEICHEN = 300_000;         // klein halten: der Worker hat 10 ms je Anfrage
const PAKET_EINTRAEGE = 40;

export class Bestand {
  constructor({ athlet, schluessel, token }) {
    this.athlet = athlet;
    this.schluessel = schluessel;
    this.token = token;
    this.werte = { plan: new Map(), akt: new Map(), zu: new Map(), erl: new Map(), profil: new Map(), rekorde: new Map() };
    this.rev = 0;
    this.eingang = 0;                  // wartende Lieferungen, siehe eingang.js
    this.hinweis = null;               // 'schluessel': Garmin nimmt ihn nicht mehr an
    this.details = new Map();
    this.hoerer = new Set();
    this.kette = Promise.resolve();    // Schreiben und Nachsehen nacheinander
  }

  /** fn({ arten: Set<string>, eigen: boolean }) bei jeder Änderung. */
  beobachte(fn) { this.hoerer.add(fn); return () => this.hoerer.delete(fn); }
  melde(arten, eigen) { if (arten.size) for (const fn of this.hoerer) fn({ arten, eigen }); }

  bindung(art, id) { return `tp1|${this.athlet.id}|${art}|${id}`; }
  nacheinander(fn) { const p = this.kette.then(fn); this.kette = p.catch(() => {}); return p; }

  /** Alles holen, was sich seit dem letzten Mal geändert hat (beim ersten Mal: alles). */
  nachsehen() { return this.nacheinander(() => this.hole()); }

  async hole() {
    const arten = new Set();
    for (let weiter = true; weiter;) {
      const r = await anfrage(`/a/${this.athlet.id}/eintraege?seit=${this.rev}`, { token: this.token });
      const klar = await Promise.all(r.eintraege.map(async ([art, id, daten]) => {
        try { return [art, id, daten && await entschluesseln(this.schluessel, daten, this.bindung(art, id))]; }
        catch { console.warn('Eintrag nicht lesbar:', art, id); return null; }
      }));
      for (const k of klar) {
        if (!k || !this.werte[k[0]]) continue;
        const [art, id, wert] = k;
        if (wert == null) this.werte[art].delete(id); else this.werte[art].set(id, wert);
        if (art === 'akt') this.details.delete(id);
        arten.add(art);
      }
      this.rev = r.rev;
      this.eingang = r.eingang || 0;
      this.hinweis = r.hinweis || null;
      weiter = r.weiter;
    }
    this.melde(arten, false);
    return arten.size > 0;
  }

  /**
   * @param {[string, string, object][]} setze    [Art, Kennung, Wert]
   * @param {[string, string][]} [loesche]
   */
  async speichern(setze, loesche = []) {
    const alle = [...setze, ...loesche.map(([art, id]) => [art, id, null])];
    const arten = new Set();
    const vorher = [];
    for (const [art, id, wert] of alle) {
      if (art === 'detail') {
        if (wert) this.details.set(id, Promise.resolve(wert)); else this.details.delete(id);
        continue;
      }
      const m = this.werte[art];
      vorher.push([m, id, m.get(id), wert]);
      if (wert == null) m.delete(id); else m.set(id, wert);
      arten.add(art);
    }
    this.melde(arten, true);
    try {
      const pakete = [];
      let paket = null;
      for (const [art, id, wert] of alle) {
        const daten = wert == null ? null : await verschluesseln(this.schluessel, wert, this.bindung(art, id));
        // Kennzahlen und Verlauf einer Aktivität gehören in dieselbe Anfrage.
        const voll = paket && paket.id !== id && (paket.zeichen > PAKET_ZEICHEN || paket.n >= PAKET_EINTRAEGE);
        if (!paket || voll) pakete.push(paket = { setze: [], loesche: [], zeichen: 0, n: 0 });
        if (daten) paket.setze.push([art, id, daten]); else paket.loesche.push([art, id]);
        paket.id = id; paket.n += 1; paket.zeichen += daten?.length || 0;
      }
      await this.nacheinander(async () => {
        for (const p of pakete) {
          const { rev } = await anfrage(`/a/${this.athlet.id}/eintraege`, {
            token: this.token, daten: { setze: p.setze, loesche: p.loesche },
          });
          if (rev === this.rev + 1) this.rev = rev;       // sonst hat jemand dazwischen geschrieben
          else await this.hole();
        }
      });
    } catch (e) {
      for (const [m, id, alt, wert] of vorher.reverse()) {
        if ((m.get(id) ?? null) !== wert) continue;       // inzwischen anders geändert
        if (alt === undefined) m.delete(id); else m.set(id, alt);
      }
      this.melde(arten, false);
      throw e;
    }
  }

  /** Verlaufsdaten einer Aktivität. */
  detail(id) {
    if (!this.details.has(id)) {
      const p = anfrage(`/a/${this.athlet.id}/detail/${id}`, { token: this.token })
        .then((r) => entschluesseln(this.schluessel, r.daten, this.bindung('detail', id)));
      p.catch(() => this.details.delete(id));
      this.details.set(id, p);
    }
    return this.details.get(id);
  }
}
