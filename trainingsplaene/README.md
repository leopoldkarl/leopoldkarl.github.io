# Trainingspläne unter leopoldkarl.com/trainingspläne

Trainingspläne für Freunde: der Trainer schreibt den Plan in einen Kalender,
jeder Athlet meldet sich mit eigenem Nutzernamen und Passwort an, sieht seinen
Plan und lädt seine Aktivitäten hoch. Was halbwegs zusammenpasst, wird von
selbst verknüpft. Übersicht, Fitness, Bestleistungen und die Seite einer
Aktivität sind die Ansichten von `/training`, mit den Daten des Athleten.

Wie `/training` und `/kalender`: nicht von der Hauptseite verlinkt, `noindex`,
kein GoatCounter, keine Abhängigkeiten.

    trainingspläne/index.html     die Seite, erzeugt – nicht von Hand ändern
    trainingsplaene/
      index.html                  leitet von der Schreibweise ohne Umlaut weiter
      seite.html                  Vorlage der Seite
      seite-erzeugen.mjs          macht aus der Vorlage die Seite
      trainingsplaene.css, js/    das Programm
      tests/                      Prüfungen
    training/                     Ansichten, Diagramme, Farben (mitbenutzt)
    kalender/worker/src/trainingsplaene.js    die Serverseite

## Einrichtung (einmalig)

1. **Server ausliefern.** Die Trainingspläne laufen im selben Worker wie der
   Kalender, mit eigenen Tabellen; die legt er beim ersten Aufruf selbst an.

        cd kalender\worker
        npx.cmd wrangler deploy

2. **Adresse eintragen.** Der Befehl gibt am Ende die Adresse des Workers aus
   (`https://kalender.….workers.dev`, dieselbe wie im Kalender unter ⋯ →
   Abgleich). Sie kommt nach `js/config.js`; danach die Seite neu erzeugen und
   pushen:

        node trainingsplaene/seite-erzeugen.mjs

3. **Trainer-Konto anlegen.** Die Seite zeigt beim ersten Besuch ein Formular
   dafür. Ausweis ist das Token des Kalenders; in einem Browser, in dem der
   Kalender-Abgleich läuft, ist es schon da. Das geht genau einmal.
4. **Zugänge anlegen** unter „Zugänge“. Das Passwort wird vorgeschlagen und nur
   in diesem Moment angezeigt; der Text zum Weiterschicken steht dabei.

## Bedienung

**Trainer.** Oben rechts steht, wessen Plan offen ist. „+“ an einem Tag trägt
eine Einheit ein (Sportart, Dauer, Distanz, Intensität, Beschreibung – alles bis
auf Tag und Sportart freiwillig) oder eine Notiz wie „Ruhetag“. Ein Klick
bearbeitet, Ziehen verschiebt, Ziehen mit Strg kopiert. „Kopieren“ und
„Einfügen“ neben der Kalenderwoche übertragen eine ganze Woche, auch zu einem
anderen Athleten. Dauer: `60`, `1:15`, `1,5 h`; Distanz: `12,5` oder `400 m`.
Bei Kraft kommen einzelne Übungen dazu, Satz für Satz mit Wiederholungen (oder
Sekunden) und Gewicht.

**Athlet.** Sieht den Plan, kann ihn aber nicht ändern. Lädt Aktivitäten hoch,
ändert Verknüpfungen von Hand, trägt Schwellenwerte und eigene Bestleistungen
ein. Der Trainer kann das alles ebenfalls.

**Abhaken.** Ohne Aufzeichnung genügt ein Klick auf das Kästchen im Kalender
(bis heute; Künftiges im Fenster der Einheit). Das heißt „wie geplant“; im
Fenster lassen sich andere Zahlen und bei Kraft die gemachten Übungen
eintragen, geplant und gemacht stehen dann nebeneinander. Abgehaktes zählt in
der Wochensumme des Kalenders. Übersicht, Fitness und Bestleistungen rechnen
nur mit Aktivitäten. Kommt später eine passende Aktivität dazu, gelten deren
Zahlen; die Übungen bleiben.

Änderungen der anderen Seite erscheinen beim Zurückkommen auf die Seite und
sonst alle zwei Minuten.

## Dateien

FIT, TCX, GPX, einzeln, mehrere auf einmal oder als ZIP. Gelesen werden sie im
Browser; gespeichert werden nur Kennzahlen und Verlauf, nicht die Datei selbst.
FIT enthält am meisten (Runden, Bahnen, Sätze), GPX oft nur Strecke, Zeit und
Puls.

- **Garmin:** connect.garmin.com im Browser, Aktivität → Zahnrad → „Original
  exportieren“. Die Handy-App kann das nicht.
- **Strava:** strava.com im Browser, Aktivität → ⋯ → „Original exportieren“.

Was schon da ist oder sich zu mehr als der Hälfte mit etwas Vorhandenem
überschneidet, wird übersprungen. Wechselzonen eines Triathlons bleiben weg, die
Disziplinen werden einzelne Aktivitäten.

`js/aufbereitung.js` ist das Gegenstück zu `training/sync/fitproc.py` und
`metrics.py` und muss dieselben Zahlen liefern, sonst zeigen die gemeinsamen
Ansichten Verschiedenes. Wer dort etwas ändert, ändert es hier mit; ein Test
vergleicht beide.

## Verknüpfung

Gespeichert ist nur, was von Hand festgelegt wurde. Alles andere wird bei jeder
Änderung neu bestimmt (`js/zuordnung.js`), also auch, wenn eine Einheit
verschoben wird. Immer nur innerhalb derselben Sportart:

1. Am selben Tag, wenn Dauer bzw. Distanz zwischen der Hälfte und dem Doppelten
   des Geplanten liegt. Ohne geplante Zahlen genügen Tag und Sportart.
2. Mehrere Aktivitäten für eine Einheit (Einlaufen, Hauptteil, Auslaufen), wenn
   die Summe näher am Plan liegt als eine allein.
3. Was dann offen ist, einen Tag früher oder später, wenn es zwischen drei
   Vierteln und vier Dritteln des Geplanten liegt.

Farben: grün bis ±20 %, gelb bis ±50 %, darüber orange; rot ist nicht gemacht.
Gemessen an der Dauer, ohne geplante Dauer an der Distanz.

## Anmeldung und Datenschutz

GitHub Pages kann niemanden anmelden. Zugänge prüft deshalb der Worker: nur der
Trainer legt welche an und schreibt Pläne, und jeder Athlet kommt nur an das
Eigene. Die Seite blendet bloß aus, was der Worker ohnehin ablehnt.

Plan, Aktivitäten und alles andere werden im Browser verschlüsselt
(AES-256-GCM), bevor sie den Rechner verlassen. Der Server kennt Nutzernamen,
Zeitpunkte sowie Anzahl, Art und Größe der Einträge, aber nicht den Inhalt.
Passwörter kommen dort nie an.

- Je Athlet ein zufälliger Datenschlüssel, zweimal verpackt: mit dem Passwort
  des Athleten und mit dem Trainerschlüssel. Der Trainerschlüssel ist mit dem
  Passwort des Trainers verpackt.
- Aus einem Passwort entstehen mit PBKDF2-SHA256 (600 000 Runden) und HKDF zwei
  Schlüssel: einer zum Anmelden, von dem der Server nur den SHA-256 kennt, und
  einer zum Auspacken, der den Browser nie verlässt.
- Nach 8 Fehlversuchen für einen Namen ist von dieser Adresse aus eine
  Viertelstunde Pause (40 über alle Namen; 100 je Name über alle Adressen).
- „Angemeldet bleiben“ gilt 180 Tage. Ohne den Haken endet die Anmeldung, wenn
  die Seite geschlossen oder neu geladen wird.

**Passwort vergessen.** Einem Athleten setzt der Trainer unter „Zugänge“ ein
neues; die Daten bleiben. Für den Trainer gibt es das nicht: **ohne sein
Passwort kann er die Pläne nicht mehr lesen.** Auch das Token des Kalenders
hilft dann nicht. Die Athleten kommen weiterhin an ihre.

Nach außen geht sonst: Kartenkacheln von `tile.openstreetmap.org` (der Server
sieht den betrachteten Ausschnitt) und die Schriften von Google, wie bei
`/training`.

## Grenzen

- 90 MB je Zugang, mehr als 1500 Stunden Aufzeichnung. Die Datenbank fasst im
  Gratis-Tarif 500 MB und gehört auch dem Kalender.
- Ändern zwei denselben Eintrag gleichzeitig, gewinnt der spätere.
- Ohne Netz lässt sich nichts ansehen oder speichern.
- Ein eigenes Backup gibt es nicht. Cloudflare kann die Datenbank auf jeden
  Zeitpunkt der letzten 7 Tage zurücksetzen (Gratis-Tarif), dann aber ganz, also
  samt Kalender: `npx.cmd wrangler d1 time-travel restore kalender --timestamp=…`

## Nach Änderungen

    node trainingsplaene/seite-erzeugen.mjs      immer, auch nach Änderungen an /training/js
    node trainingsplaene/tests/run.mjs           alle Prüfungen
    node trainingsplaene/tests/run.mjs unit      nur die ohne Browser

Die Seite lädt jedes Modul mit einem Fingerabdruck seines Inhalts, weil GitHub
Pages Dateien zehn Minuten lang ungeprüft wiederverwenden lässt. Wird sie nicht
neu erzeugt, sieht man Änderungen entsprechend später.

Die Prüfungen laufen gegen den echten Worker-Code mit SQLite statt D1 und
brauchen Node ab 22.13, für den Browserteil Playwright mit Chromium, für den
Vergleich mit dem Python-Skript `garmin-fit-sdk`.

Nach Änderungen an `kalender/worker/src` zusätzlich `npx.cmd wrangler deploy`.
