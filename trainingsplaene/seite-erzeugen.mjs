// seite-erzeugen.mjs — /trainingspläne/index.html aus seite.html erzeugen.
//
//   node trainingsplaene/seite-erzeugen.mjs
//
// Die Seite liegt unter der Adresse mit Umlaut, das Programm unter
// /trainingsplaene/ und (zum Teil) /training/. Alle Module und Stylesheets
// werden mit einem Inhalts-Fingerabdruck geladen (?v=…, Module über eine
// Import-Map): GitHub Pages lässt Browser Dateien zehn Minuten lang ungeprüft
// wiederverwenden, und direkt nach einer Änderung liefe sonst bei jemandem
// neuer mit altem Code zusammen. Dasselbe Mittel wie bei /kalender-mit-sophia.
//
// Nach jeder Änderung an /trainingsplaene/js, den Stylesheets oder den
// mitbenutzten Modulen von /training neu erzeugen; tests/unit/seite.mjs prüft,
// dass die Seite aktuell ist.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HIER, '..');
const START = '/trainingsplaene/js/app.js';
const STILE = ['/training/training.css', '/trainingsplaene/trainingsplaene.css'];
export const QUELLE = path.join(HIER, 'seite.html');
export const ZIEL = path.join(REPO, 'trainingspläne'.normalize('NFC'), 'index.html');

const lies = (url) => readFileSync(path.join(REPO, url), 'utf8');
const mitStempel = (url) => `${url}?v=${createHash('sha256').update(lies(url)).digest('hex').slice(0, 10)}`;

/** Alle Module, die vom Einstieg aus erreichbar sind. */
export function module(start = START) {
  const da = new Set();
  const offen = [start];
  while (offen.length) {
    const url = offen.pop();
    if (da.has(url)) continue;
    da.add(url);
    for (const m of lies(url).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*'(\.{1,2}\/[^']+)'/g)) {
      offen.push(path.posix.join(path.posix.dirname(url), m[1]));
    }
  }
  return [...da].sort();
}

export function erzeuge() {
  let html = readFileSync(QUELLE, 'utf8');
  const ersetze = (a, b) => {
    if (html.split(a).length !== 2) throw new Error(`„${a}“ steht nicht genau einmal in seite.html.`);
    html = html.replace(a, () => b);
  };
  ersetze('<!doctype html>\n', '<!doctype html>\n<!-- Erzeugt aus /trainingsplaene/seite.html, nicht von Hand ändern:\n     node trainingsplaene/seite-erzeugen.mjs -->\n');
  for (const s of STILE) ersetze(`href="${s}"`, `href="${mitStempel(s)}"`);
  const karte = { imports: Object.fromEntries(module().filter((u) => u !== START).map((u) => [u, mitStempel(u)])) };
  ersetze(`<script type="module" src="${START}"></script>`,
    `<script type="importmap">\n${JSON.stringify(karte, null, 2)}\n</script>\n  <script type="module" src="${mitStempel(START)}"></script>`);
  return html;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(path.dirname(ZIEL), { recursive: true });
  writeFileSync(ZIEL, erzeuge());
  console.log(`geschrieben: ${path.relative(process.cwd(), ZIEL)}`);
}
