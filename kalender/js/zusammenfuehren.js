// zusammenfuehren.js — zwei Staende des gemeinsamen Kalenders vereinen.
//
// Im eigenen Kalender gilt bei einem Konflikt: der Stand des Servers gewinnt,
// der eigene wird als Sicherung abgelegt. Das reicht, solange nur eine Person
// schreibt. Im gemeinsamen Kalender schreiben zwei — und Leos Geraete
// zusaetzlich bei jeder Uebernahme aus /kalender —, da wuerde „der Server
// gewinnt" regelmaessig einen Termin der anderen Seite verschlucken.
//
// Deshalb hier ein Drei-Wege-Abgleich je Eintrag: `basis` ist der Stand, auf
// dem das Geraet zuletzt mit dem Server einig war, `lokal` der eigene, `fern`
// der des Servers. Fuer jeden Termin (und jede Kategorie) einzeln:
//
//   nur eine Seite hat ihn gegenueber der Basis veraendert -> diese Seite
//   beide haben ihn veraendert                             -> fern gewinnt (Konflikt)
//   eine Seite hat ihn geloescht, die andere nicht angefasst -> geloescht
//   eine Seite hat ihn geloescht, die andere veraendert   -> die Veraenderung bleibt
//   neu auf einer Seite                                    -> kommt dazu
//
// Alles, was keine Liste mit IDs ist (Einstellungen, Buchfuehrung der
// Uebernahme), wird als Ganzes nach derselben Regel behandelt.

const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function listeMitIds(v) {
  return Array.isArray(v) && v.every((x) => x && typeof x === 'object' && typeof x.id === 'string');
}

function vereineListe(basis = [], lokal = [], fern = []) {
  const B = new Map(basis.map((x) => [x.id, x]));
  const L = new Map(lokal.map((x) => [x.id, x]));
  const F = new Map(fern.map((x) => [x.id, x]));
  const out = [];
  let konflikte = 0;
  const nimm = (id) => {
    const b = B.get(id); const l = L.get(id); const f = F.get(id);
    if (l && f) {
      if (gleich(l, f)) return l;
      if (b && gleich(l, b)) return f;
      if (b && gleich(f, b)) return l;
      konflikte += 1;
      return f;
    }
    if (l && !f) {
      if (!b) return l;                    // lokal neu
      return gleich(l, b) ? null : l;      // fern geloescht; lokal veraendert -> bleibt
    }
    if (f && !l) {
      if (!b) return f;                    // fern neu
      return gleich(f, b) ? null : f;      // lokal geloescht; fern veraendert -> bleibt
    }
    return null;
  };
  const gesehen = new Set();
  for (const f of fern) { gesehen.add(f.id); const x = nimm(f.id); if (x) out.push(x); }
  for (const l of lokal) {
    if (gesehen.has(l.id)) continue;
    gesehen.add(l.id);
    const x = nimm(l.id);
    if (x) out.push(x);
  }
  return { liste: out, konflikte };
}

/**
 * @returns {{state: object, konflikte: number}}
 */
export function zusammenfuehren(basis, lokal, fern) {
  const out = {};
  let konflikte = 0;
  const schluessel = new Set([...Object.keys(fern || {}), ...Object.keys(lokal || {})]);
  for (const k of schluessel) {
    const b = basis ? basis[k] : undefined;
    const l = lokal[k];
    const f = fern[k];
    if (listeMitIds(l) && listeMitIds(f) && (b === undefined || listeMitIds(b))) {
      const r = vereineListe(b || [], l, f);
      out[k] = r.liste;
      konflikte += r.konflikte;
      continue;
    }
    if (gleich(l, f)) { out[k] = f; continue; }
    if (gleich(l, b)) { out[k] = f; continue; }
    if (gleich(f, b)) { out[k] = l; continue; }
    if (k === 'leoImport' && l && f) {
      // Beide Seiten haben uebernommen: der neuere Stand von /kalender zaehlt.
      out[k] = (Number(l.v) || 0) > (Number(f.v) || 0) ? l : f;
      continue;
    }
    out[k] = f === undefined ? l : f;
    konflikte += 1;
  }
  return { state: out, konflikte };
}
