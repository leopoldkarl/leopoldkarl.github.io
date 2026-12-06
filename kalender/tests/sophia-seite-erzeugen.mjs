// sophia-seite-erzeugen.mjs — /kalender-mit-sophia/index.html aus
// /kalender/index.html erzeugen.
//
// Beide Seiten sind dasselbe Markup und derselbe Code; der gemeinsame
// Kalender setzt <html data-modus="sophia"> (alles Weitere folgt in
// js/modus.js). Eine Kopie von Hand liefe auseinander, sobald ein Dialog
// dazukommt — deshalb erzeugt und von tests/unit/sophia-seite.mjs geprueft.
//
// Was die erzeugte Seite zusaetzlich tut, und warum:
//
//   * Die Reiterleiste fehlt im Markup ganz, statt nur per CSS versteckt zu
//     sein: im gemeinsamen Kalender gibt es nichts umzuschalten.
//   * Ein kleiner <style>-Block im Kopf versteckt Reiter und Aufgaben-Leiste
//     und zeigt den Namen — unabhaengig davon, welche kalender.css der
//     Browser gerade im Zwischenspeicher hat.
//   * Alle Module und das Stylesheet werden mit einem Inhalts-Fingerabdruck
//     geladen (?v=…; fuer die Module ueber eine Import-Map). GitHub Pages
//     erlaubt Browsern, Dateien zehn Minuten lang ungeprueft wiederzuverwenden.
//     Ohne Fingerabdruck konnte direkt nach einer Aenderung die neue Seite mit
//     dem alten app.js laufen — und das kennt den Sophia-Modus nicht, zeigt
//     also Leos eigenen Kalender samt allen Reitern.
//
//   node kalender/tests/sophia-seite-erzeugen.mjs

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const KALENDER = path.resolve(HIER, '..');
export const QUELLE = path.join(KALENDER, 'index.html');
export const ZIEL = path.resolve(KALENDER, '..', 'kalender-mit-sophia', 'index.html');

const KOPF = `<!-- Erzeugt aus /kalender/index.html: dieselbe Seite im Modus „sophia"
     (Kalender Sophia & Leo). Nicht von Hand aendern — tests/unit/sophia-seite.mjs
     prueft, dass sie aktuell ist; neu erzeugen mit
     node kalender/tests/sophia-seite-erzeugen.mjs -->
`;

const fingerabdruck = (datei) => createHash('sha256').update(readFileSync(datei)).digest('hex').slice(0, 10);

/** Fingerabdruecke aller Module unter /kalender/js und des Stylesheets. */
export function versionen() {
  const js = readdirSync(path.join(KALENDER, 'js')).filter((f) => f.endsWith('.js')).sort();
  return {
    css: fingerabdruck(path.join(KALENDER, 'kalender.css')),
    js: Object.fromEntries(js.map((f) => [f, fingerabdruck(path.join(KALENDER, 'js', f))])),
  };
}

export function erzeuge(src, v = versionen()) {
  const ersetze = (text, a, b) => {
    if (text.split(a).length !== 2) throw new Error(`„${a.slice(0, 60)}" steht nicht genau einmal in /kalender/index.html.`);
    return text.replace(a, b);
  };
  let out = ersetze(src, '<html lang="de">', '<html lang="de" data-modus="sophia">');
  out = ersetze(out, '<title>Kalender</title>', '<title>Kalender Sophia &amp; Leo</title>');
  out = ersetze(out, '<!doctype html>\n', `<!doctype html>\n${KOPF}`);

  // Reiterleiste entfernen.
  const nav = /\n[ \t]*<nav class="segmented pages"[\s\S]*?<\/nav>\n/;
  if (!nav.test(out)) throw new Error('Reiterleiste <nav class="segmented pages"> nicht gefunden.');
  out = out.replace(nav, '\n');

  // Stylesheet mit Fingerabdruck, dazu die Regeln, die nicht vom Cache abhaengen duerfen.
  out = ersetze(out, '<link rel="stylesheet" href="/kalender/kalender.css" />',
    `<link rel="stylesheet" href="/kalender/kalender.css?v=${v.css}" />
  <style>
    /* Unabhaengig von kalender.css: nur K, keine Aufgaben-Leiste, der Name statt der Reiter. */
    nav.pages, #panel-tasks { display: none !important; }
    .modus-name { display: inline-flex !important; align-items: center; font-weight: 700; padding: 0 0.3rem; white-space: nowrap; }
  </style>`);

  // Module mit Fingerabdruck: das Einstiegsskript direkt, alle weiteren ueber die Import-Map.
  const map = { imports: Object.fromEntries(Object.entries(v.js).map(([f, h]) => [`/kalender/js/${f}`, `/kalender/js/${f}?v=${h}`])) };
  out = ersetze(out, '<script type="module" src="/kalender/js/app.js"></script>',
    `<script type="importmap">\n${JSON.stringify(map, null, 2)}\n</script>\n<script type="module" src="/kalender/js/app.js?v=${v.js['app.js']}"></script>`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(path.dirname(ZIEL), { recursive: true });
  writeFileSync(ZIEL, erzeuge(readFileSync(QUELLE, 'utf8')));
  console.log(`geschrieben: ${path.relative(process.cwd(), ZIEL)}`);
}
