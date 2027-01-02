// automatik.js — einrichten, dass Garmin Connect oder Apple Health neue
// Aktivitäten von selbst schicken. Das dürfen der Athlet und der Trainer.

import { h } from '../../training/js/charts.js';
import { segmented } from '../../training/js/ui.js';
import * as E from './eingang.js';
import { appleLink } from './apple.js';
import { ladeProgramm } from './garmin.js';
import { dialog, frage, meldung, fehlertext, tagKurz } from './teile.js';

const NACHSEHEN = 8000;                // ms; solange das Fenster offen ist, damit man den Erfolg sieht
const APP_STORE = 'https://apps.apple.com/app/id1115567069';
const SCHLUESSEL_SEITE = 'https://connect.garmin.com/app/settings/personalApiToken';

// iPads geben sich als Mac aus, haben aber Berührung.
const istIPhone = () => /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const istWindows = () => /Windows/.test(navigator.userAgent);

const wann = (iso) => {
  const d = new Date(iso);
  const z = (n) => String(n).padStart(2, '0');
  return `${tagKurz(`${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`)}, ${z(d.getHours())}:${z(d.getMinutes())}`;
};

const extern = (href, text) => h('a', { href, target: '_blank', rel: 'noopener', text });

function speichere(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/** @param {() => object} hol  aktueller Kontext { bestand, fuer, leereEingang, prefs, zeichne } */
export function automatikDialog(hol) {
  const { bestand: b, fuer } = hol();
  let wahl = hol().prefs.get('quelle', null) || (istIPhone() ? 'apple' : 'garmin');
  let stand = null;                    // Auskunft des Servers
  const kopf = h('div', { class: 'au-stand', role: 'status' }, h('p', { class: 'muted', text: 'Einen Moment …' }));
  const wege = h('div');
  const fuss = h('div');
  const el = dialog(fuer ? `Automatisch hochladen für ${fuer}` : 'Automatisch hochladen', h('div', {}, kopf, wege, fuss,
    h('div', { class: 'dlg-foot' }, h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'btn', text: 'Schließen', onclick: () => el.close() }))),
  { klasse: 'tp-automatik', beimSchliessen: () => clearInterval(uhr) });

  const an = () => !!(stand?.einwurf && E.automatik(b));

  /** Knopf, der während der Arbeit gesperrt ist und Fehler meldet. */
  const knopf = (text, tun, klasse = 'btn') => h('button', { type: 'button', class: klasse, text, onclick: async (ev) => {
    const k = ev.currentTarget;
    k.disabled = true;
    try { await tun(k); } catch (e) { meldung(fehlertext(e), { fehler: true }); }
    k.disabled = false;
  } });
  const mitAdresse = async () => { if (!an()) { await E.einschalten(b); await frisch(); } return E.adresse(b); };

  /* ---------------------------------------------------------------- Wege */

  const garmin = () => [
    h('p', { class: 'note', text: `Ein kleines Programm auf ${fuer ? 'dem' : 'deinem'} Windows-Computer holt alle zwei Stunden, was es in Garmin Connect Neues gibt, beim ersten Mal die letzten 30 Tage. Der Computer muss dafür nur hin und wieder laufen.` }),
    h('ol', { class: 'au-schritte' },
      h('li', {}, knopf('Programm herunterladen', async () => speichere(await ladeProgramm(await mitAdresse()), 'garmin-abgleich.cmd'), 'btn primary'),
        istWindows() ? null : h('p', { class: 'muted', text: 'Am besten öffnest du diese Seite dafür gleich auf dem Windows-Computer.' })),
      h('li', {}, 'Die Datei mit einem Doppelklick starten. Windows warnt, weil sie nicht signiert ist: im Browser „Behalten“ wählen, danach „Weitere Informationen“ und „Trotzdem ausführen“.'),
      h('li', {}, 'Das Programm fragt nach einem persönlichen Schlüssel von Garmin und öffnet gleich die ', extern(SCHLUESSEL_SEITE, 'Seite, auf der du ihn anlegst'),
        '. Nimm die längste Gültigkeit, ein Jahr.')),
    h('p', { class: 'au-wichtig' }, h('b', { text: 'Den Garmin-Schlüssel nur in das Programm eingeben, nie hier und nie weitergeben. ' }),
      'Er bleibt verschlüsselt auf dem Computer. Läuft er ab, steht das hier im Kalender.'),
    fuer ? h('p', { class: 'muted', text: `Du kannst das Programm auch an ${fuer} weitergeben: Es enthält nur die Adresse, an die es Aktivitäten schickt.` }) : null,
    h('p', { class: 'muted', text: 'Ohne Windows, aber mit iPhone: Garmin Connect kann Trainings an Apple Health weitergeben. Dann geht der Weg über Apple, allerdings meist ohne Strecke und Pulsverlauf.' })];

  const apple = () => [
    h('p', { class: 'note' }, 'Apple gibt Trainings nur an Apps auf dem iPhone heraus, nicht an Webseiten. Das Schicken übernimmt deshalb die App „Health Auto Export“. Von selbst sendet sie nur in der Premium-Version: eine Woche gratis, danach kostenpflichtig.'),
    h('ol', { class: 'au-schritte' },
      h('li', {}, extern(APP_STORE, 'Health Auto Export im App Store laden'), ', öffnen und den Zugriff auf die Health-Daten erlauben, mindestens Trainings, Trainingsrouten und Herzfrequenz.'),
      h('li', {}, istIPhone()
        ? knopf('In der App einrichten', async () => { location.href = appleLink(await mitAdresse()); }, 'btn primary')
        : ['Diese Seite am iPhone öffnen, ', h('b', { text: 'Aktivität hochladen → Einrichten → Apple Health' }), ', und dort auf „In der App einrichten“ tippen. Das legt in der App alles Nötige an.']),
      h('li', {}, 'In der App die neue Automation „Trainingsplaene“ sichern und einmal „Run Now“ antippen. Ältere Trainings schickt dort „Manual Upload“ mit Start- und Enddatum.')),
    h('p', { class: 'muted', text: 'Die App sendet etwa alle vier Stunden, aber nur, während das iPhone entsperrt ist. Dafür muss in den iPhone-Einstellungen die Hintergrundaktualisierung an sein. Es kann also etwas dauern, bis ein Training hier erscheint.' })];

  const andere = () => [
    h('p', { class: 'note', text: 'Jede App und jedes Skript, das eine Datei per HTTP-POST an eine Adresse schicken kann: FIT, TCX, GPX, ZIP oder JSON aus Health Auto Export, als Inhalt der Anfrage, höchstens 12 MB.' }),
    an() ? h('div', { class: 'tp-pwfeld' }, h('input', { class: 'input', readonly: true, value: E.adresse(b), 'aria-label': 'Adresse', onfocus: (ev) => ev.target.select() }),
      knopf('Kopieren', async (k) => { await navigator.clipboard.writeText(E.adresse(b)); k.textContent = 'Kopiert ✓'; }, 'mini-btn'))
      : knopf('Adresse anlegen', mitAdresse, 'btn primary'),
    h('p', { class: 'muted', text: 'Wer die Adresse kennt, kann etwas schicken, aber nichts lesen. Behalte sie trotzdem für dich.' })];

  /* ---------------------------------------------------------------- Zeichnen */

  function zeichneStand() {
    const { einwurf, liste } = stand;
    const unlesbar = liste.filter((l) => l.unlesbar);
    kopf.replaceChildren(
      !an() ? h('p', { text: 'Einmal einrichten, dann kommen neue Aktivitäten von selbst und werden wie beim Hochladen mit dem Plan verknüpft.' })
        : h('p', {}, h('span', { class: `au-punkt ${einwurf.hinweis ? 'mittel' : einwurf.geliefert ? 'gut' : ''}` }),
          einwurf.geliefert ? `Zuletzt angekommen: ${wann(einwurf.geliefert)}.` : 'Adresse angelegt, aber noch nichts angekommen.',
          einwurf.gemeldet && einwurf.gemeldet !== einwurf.geliefert ? ` Letzte Meldung: ${wann(einwurf.gemeldet)}.` : ''),
      ...(an() && einwurf.hinweis === 'schluessel' ? [h('p', { class: 'au-wichtig' }, h('b', { text: 'Garmin nimmt den Schlüssel nicht mehr an. ' }),
        'Starte das Programm auf dem Windows-Computer noch einmal und wähle „2 Neuen Garmin-Schlüssel eintragen“. Hast du die Datei nicht mehr, lade sie unten neu herunter.')] : []),
      ...unlesbar.map((l) => h('div', { class: 'tp-zeile aus' }, h('span', { text: '!' }), h('span', { text: `Nicht lesbar: Lieferung vom ${wann(l.zeit)}` }),
        h('span', { class: 'tp-knoepfe' },
          knopf('Herunterladen', async () => { const bytes = await E.lade(b, l); if (bytes) speichere(new Blob([bytes]), `lieferung-${l.zeit.slice(0, 10)}`); }, 'mini-btn'),
          knopf('Verwerfen', async () => { await E.verwirf(b, l.id); await frisch(); }, 'mini-btn')))));
  }

  function zeichneWege() {
    wege.replaceChildren(
      segmented([['garmin', 'Garmin Connect'], ['apple', 'Apple Health'], ['andere', 'Andere']], wahl, (v) => {
        wahl = v;
        hol().prefs.set('quelle', v);
        zeichneWege();
      }, 'Quelle'),
      h('div', { class: 'au-weg' }, ({ garmin, apple, andere }[wahl] || garmin)()));
    fuss.replaceChildren(...(an() ? [h('details', { class: 'more' }, h('summary', { text: 'Adresse wechseln oder abschalten' }),
      h('p', { class: 'note', text: 'Programm und App schicken an eine Adresse, die nur für dieses Konto gilt. Mit einer neuen gilt die alte nicht mehr, und beides ist neu einzurichten. Was schon übernommen wurde, bleibt.' }),
      h('div', { class: 'tp-wahl' },
        knopf('Neue Adresse', async () => { await hol().leereEingang(); await E.einschalten(b); await frisch(); meldung('Neue Adresse angelegt. Bitte Programm und App neu einrichten.'); }, 'mini-btn'),
        knopf('Abschalten', async () => {
          if (!await frage('Automatisches Hochladen abschalten?', 'Programm und App können dann nichts mehr schicken. Das Garmin-Programm entfernst du, indem du es noch einmal startest und „3“ wählst.', 'Abschalten')) return;
          await hol().leereEingang();
          await E.ausschalten(b);
          await frisch();
        }, 'mini-btn danger')))] : []));
  }

  let gezeichnet = null;
  async function frisch() {
    stand = await E.stand(b);
    if (!el.isConnected) return;
    zeichneStand();
    // Die Anleitung nur neu zeichnen, wenn sich dort etwas ändert: sonst verschwände die Auswahl unter dem Finger.
    if (gezeichnet !== (gezeichnet = an())) zeichneWege();
  }

  async function nachsehen() {
    if (document.hidden) return;
    await frisch();
    if (an() && stand.liste.some((l) => !l.unlesbar)) {
      await b.nachsehen();
      await hol().leereEingang();
      await frisch();
    }
  }

  const uhr = setInterval(() => nachsehen().catch(() => {}), NACHSEHEN);
  nachsehen().catch((e) => { kopf.replaceChildren(h('p', { class: 'form-error', role: 'alert', text: fehlertext(e) })); });
}
