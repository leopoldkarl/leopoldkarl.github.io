// sophia-seite-erzeugen.mjs — /kalender-mit-sophia/index.html aus
// /kalender/index.html erzeugen.
//
// Beide Seiten sind dasselbe Markup; der gemeinsame Kalender setzt nur
// <html data-modus="sophia"> und einen eigenen Titel (alles andere folgt in
// js/modus.js). Eine Kopie von Hand liefe auseinander, sobald ein Dialog
// dazukommt — deshalb erzeugt und von tests/unit/sophia-seite.mjs geprueft.
//
//   node kalender/tests/sophia-seite-erzeugen.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const QUELLE = path.resolve(HIER, '..', 'index.html');
export const ZIEL = path.resolve(HIER, '..', '..', 'kalender-mit-sophia', 'index.html');

const KOPF = `<!-- Erzeugt aus /kalender/index.html: dieselbe Seite, nur data-modus="sophia"
     und der Titel weichen ab. Nicht von Hand aendern — tests/unit/sophia-seite.mjs
     prueft, dass beide gleich bleiben; neu erzeugen mit
     node kalender/tests/sophia-seite-erzeugen.mjs -->
`;

export function erzeuge(src) {
  const ersetze = (text, a, b) => {
    if (text.split(a).length !== 2) throw new Error(`„${a}" steht nicht genau einmal in /kalender/index.html.`);
    return text.replace(a, b);
  };
  let out = ersetze(src, '<html lang="de">', '<html lang="de" data-modus="sophia">');
  out = ersetze(out, '<title>Kalender</title>', '<title>Kalender Sophia &amp; Leo</title>');
  out = ersetze(out, '<!doctype html>\n', `<!doctype html>\n${KOPF}`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(path.dirname(ZIEL), { recursive: true });
  writeFileSync(ZIEL, erzeuge(readFileSync(QUELLE, 'utf8')));
  console.log(`geschrieben: ${path.relative(process.cwd(), ZIEL)}`);
}
