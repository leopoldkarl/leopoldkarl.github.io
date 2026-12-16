# Aufgaben, Planung, Tagebuch, Kalender

Acht Seiten unter `/kalender/`, in dieser Reihenfolge und mit diesen Kürzeln:

    A    Aufgaben
    TA   Tagesplanung
    WP   Wochenplanung
    MP   Matheplan
    TP   Trainingsplan
    TB   Tagebuch
    K    Kalender
    SS   Simple and Stupid

(Bis November 2026 hieß die Tagesplanung „TP"; das Kürzel gehört jetzt dem
Trainingsplan. Die URL-Fragmente `#tagesplanung` usw. sind unverändert.)

Dazu der gemeinsame **Kalender Sophia & Leo** unter `/kalender-mit-sophia/` —
nur die Seite K, mit Leos Terminen; siehe „Kalender Sophia & Leo".

Umschalten über die Reiter, über `1`…`8`, oder mit `Strg+A` (vorwärts) und
`Strg+⇧+A` (rückwärts). Die Seite steht im URL-Fragment (`#wochenplanung`
usw.), ist also lesezeichenfähig und übersteht ein Neuladen; zuletzt
besuchte Seite wird gemerkt.

`Strg+A` behält in einem Textfeld seine gewohnte Bedeutung „alles
markieren". Die Belegung dort zu überschreiben wäre lästiger als der
Gewinn.

Die rechte Seitenleiste lässt sich über den Knopf ▦ in der Kopfleiste oder
mit `S` aus- und einblenden; der Zustand wird gemerkt. In **allen**
Wochenansichten — Kalender, Aufgaben, Wochenplanung samt Vorlagen-Modus —
teilen sich die sieben Tage immer die volle Breite gleichmäßig auf: mit
eingeblendeter Leiste schmaler, ohne sie breiter, aber nie abgeschnitten
und nie mit waagrechtem Scrollbalken. Nur unter 780 px Fensterbreite gilt
wieder eine Mindestbreite von 150 px je Spalte, weil sieben Spalten darunter
unleserlich würden.

Von der Hauptseite **nicht** verlinkt, `noindex` gesetzt, kein
Analytics-Skript eingebunden (sonst stünde der Pfad in einem fremden
Dashboard).

## Stand der Dinge

Die Daten liegen ausschließlich im `localStorage` des jeweiligen Browsers.
Daraus folgt dreierlei, und zwar unabhängig voneinander:

1. **Sync über Geräte: eingerichtet oder nicht.** Ohne eingerichteten
   Abgleich sehen Laptop und Handy verschiedene Kalender; ebenso zwei
   verschiedene Browser auf demselben Rechner und zwei verschiedene Herkünfte
   (`leopoldkarl.com` und `leopoldkarl.github.io` sind für den Browser
   getrennte Speicher). Mit Abgleich (siehe „Abgleich über den Worker")
   gleichen sich alle Geräte über einen Cloudflare Worker ab. Mehrere
   **Fenster desselben Browsers** ziehen unabhängig davon nach: siehe
   „Mehrere Fenster".
2. **Kein Zugriffsschutz nötig — noch nicht.** Die ausgelieferten Dateien
   enthalten keine Daten, sondern nur das Programm. Wer die URL kennt,
   sieht eine leere App. Ein Passwort schützt derzeit also nichts, was
   nicht ohnehin schon öffentlich wäre. Mit dem Tagebuch steigt allerdings,
   was auf dem Spiel steht, sobald eine Server-Persistenz dazukommt.
3. **Kein Backup.** Gelöschte Browserdaten bedeuten gelöschte Termine.
   Der Export im Menü (⋯) ist die einzige Sicherung.

Sobald eine Persistenz auf einem Server dazukommt, kehrt sich Punkt 2 um:
dann liegen echte Daten hinter der URL und der Zugriffsschutz wird zur
Voraussetzung, nicht zur Option.

## Aufbau

    index.html        Markup, Dialoge
    kalender.css      Design-Tokens (identisch zu /styles.css) + Layout
    js/dates.js       Datums-Helfer, lokale Wanduhrzeit ohne UTC-Umrechnung
    js/store.js       Zustand + Adapter-Interface
    js/recurrence.js  Expansion der Wiederholungsregeln
    js/ics.js         iCalendar-Export/Import
    js/contacts.js    Geburtsdaten aus Google-CSV- und vCard-Exporten
    js/views.js       reine Render-Funktionen der Kalenderansichten
    js/tasks.js       Aufgabenseite: Ansichten und Zeigergesten
    js/journal.js     Tagebuchseite: Feldtypen, Summen, Layout
    js/plan.js        Tages- und Wochenplanung, Vorlagen
    js/matheplan.js   Matheplan: Wochenraster der Mathe-Blöcke
    js/trainingsplan.js  Trainingsplan: Einheiten, Kacheln je Sportart
    js/projektquelle.js  liest den Stand von /projekte (nur lesend)
    js/trainingquelle.js holt das Ist über das Modul von /training
    js/ss.js          SS: acht feste Felder je Tag
    js/tooltip.js     voller Titel beim Verweilen mit dem Zeiger
    js/dragscroll.js  Mitscrollen am Rand, während etwas gezogen wird
    js/crypto.js      AES-GCM + PBKDF2, Verschlüsselung im Browser
    js/keystore.js    abgeleiteter Schlüssel in IndexedDB
    js/sync.js        Abgleich mit dem Worker, Konfliktregel
    js/modus.js       eigener oder gemeinsamer Kalender (data-modus)
    js/sophia.js      Übernahme von Leos Terminen in den gemeinsamen Kalender
    js/zusammenfuehren.js  Drei-Wege-Abgleich für den gemeinsamen Kalender
    worker/           Cloudflare Worker + D1 (Datenschnittstelle)
    js/app.js         Controller: Seitenwechsel, Navigation, Dialoge
    tests/            Prüfungen (node tests/run.mjs), siehe unten

Keine Abhängigkeiten, keine Build-Kette. ES-Module, direkt aus dem Repo
ausgeliefert (`.nojekyll` ist gesetzt).

## Mehrere Fenster

Jedes Fenster hält seine eigene Kopie des Zustands im Arbeitsspeicher und
schreibt beim Speichern den **gesamten** Zustand zurück. Ohne Gegenmaßnahme
folgt daraus nicht nur, dass ein neuer Termin im anderen Fenster unsichtbar
bleibt, sondern dass dessen nächste Änderung den alten Gesamtzustand darüber
schreibt — der Termin wäre weg, und zwar endgültig, weil der Undo-Stapel im
Arbeitsspeicher des jeweiligen Fensters liegt.

Deshalb hört jedes Fenster auf das `storage`-Ereignis des eigenen Schlüssels
(`LocalStorageAdapter.watch`) und übernimmt den fremden Zustand
(`Store.adoptExternal`). Die Regeln dabei:

- **Übernommen wird ohne Zurückschreiben.** Der fremde Zustand steht bereits
  im Speicher; ein Rückschreiben ließe die Fenster gegeneinander schwingen.
  Damit gilt überall dieselbe Regel: der zuletzt geschriebene Zustand gewinnt.
  Verlieren kann man nur eine Änderung aus den letzten 250 ms (Entprellung).
- **Offene Tagebuch-Eingaben werden vorher festgeschrieben**, sonst
  verschluckte die Übernahme das gerade getippte Wort.
- **Der Undo-Stapel wird verworfen.** Seine Schnappschüsse beschreiben einen
  Zustand, den es nicht mehr gibt; ein Strg+Z darauf wäre genau das
  Überschreiben, das hier verhindert werden soll.
- **Während einer laufenden Zeigergeste** wird nicht neu gezeichnet, sondern
  erst beim Loslassen übernommen.

Das `storage`-Ereignis feuert nur in den *anderen* Fenstern, nie im
schreibenden — ein Echo auf die eigene Speicherung gibt es also nicht.

**Die Zustellung ist allerdings nicht lückenlos.** Ein eingefrorener
Hintergrund-Tab (mobil die Regel, am Desktop bei Speicherdruck) oder eine
Seite aus dem Vor-/Zurück-Cache bekommt das Ereignis gar nicht erst und liefe
danach mit veraltetem Stand weiter. Deshalb sieht jedes Fenster bei
`visibilitychange` (sichtbar), `focus` und `pageshow` (aus dem Cache geholt)
im Speicher nach: `LocalStorageAdapter.poll()` vergleicht den Rohtext mit dem
zuletzt selbst geschriebenen oder gesehenen und meldet nur eine echte
Abweichung. Verglichen wird bewusst der Rohtext und nicht
`JSON.stringify(state)` — letzteres hängt an der Schlüsselreihenfolge und
gäbe Fehlalarme, die bei jedem Fensterwechsel den Undo-Stapel löschten.
Eigene, noch nicht gespeicherte Änderungen berühren den Speicherinhalt nicht
und lösen hier folglich nichts aus.

Der Fokus ist dabei nicht redundant: wechselt man zwischen zwei nicht
verdeckten Fenstern desselben Browsers, bleibt die Sichtbarkeit unverändert.

Für verschiedene Browser oder Geräte hilft das alles nicht; dafür braucht es
einen Server-Adapter.

## Abgleich über den Worker

Aufbau: die Seite bleibt bei GitHub Pages, die Daten liegen bei einem
Cloudflare Worker mit D1 dahinter (`worker/`). Der Worker verwahrt **einen**
undurchsichtigen Block und kennt keine Kalenderlogik — verschlüsselt wird im
Browser (`js/crypto.js`: AES-256-GCM, Schlüssel per PBKDF2-HMAC-SHA-256 mit
600 000 Iterationen aus einer Passphrase, Salz im Block). Wer den Speicher
liest — Cloudflare, jemand mit dem API-Token — sieht Chiffrat.

Schnittstelle: `GET /version` (billiger Blick), `GET /state`, `PUT /state`,
`GET /health`.
Dieselben Endpunkte gibt es zusätzlich unter `/s/<name>/…` für weitere
Seiten mit eigenem Block (`projekte`, `finanzen`, `training`, `sophia`;
feste Liste `SPACES`);
jeder Namensraum ist eine eigene D1-Zeile mit eigener Version. Ein älterer
Worker ohne diese Stelle antwortet dort mit 404. Anmeldung mit `Authorization: Bearer <Token>`, zeitkonstant
verglichen; das Token liegt als Cloudflare-Secret, nicht im Repo.

Konfliktregel: der Server zählt eine Version, der Schreibende nennt seine
Basis. Weicht sie ab, antwortet der Server mit `409` und dem aktuellen Block,
statt zu überschreiben. Zusammenführen kann niemand — der Server sieht nur
Chiffrat, und zwei Gesamtzustände lassen sich ohnehin nicht sinnvoll mischen.
Also gewinnt der fremde Stand, und der eigene wird vorher als Sicherung im
`localStorage` abgelegt (`kalender.conflict.<Zeitstempel>`, höchstens drei);
sie lässt sich über „Import" wieder einspielen.

Schlüsselablage: das abgeleitete `CryptoKey` liegt **nicht exportierbar** in
IndexedDB (`js/keystore.js`). Passphrase einmal je Gerät, kein Rohschlüssel im
Speicherabzug. Wer den entsperrten Browser bedient, kommt an die Daten —
dagegen schützt diese Schicht nicht und soll es nicht.

Beim Einrichten wird das Salz **aus dem vorhandenen Block** genommen, sonst
entstünde auf jedem Gerät ein anderer Schlüssel; und es wird sofort probeweise
entschlüsselt, damit eine vertippte Passphrase dort auffällt und nicht erst
beim ersten Abgleich.

Grenzen, die man kennen sollte:

- **Passphrase vergessen heißt Daten weg.** Es gibt keine Hintertür.
- **Kein Schutz gegen Zurücksetzen:** der Server könnte eine ältere, gültig
  verschlüsselte Fassung ausliefern. AES-GCM erkennt Verfälschung, nicht Alter.
- **Beim Schließen des Fensters** wird der lokale Stand geschrieben, der
  entprellte Upload aber nicht mehr — er wird beim nächsten Start nachgeholt.
- **Freigrenzen** (Stand September 2026): Worker 100 000 Anfragen/Tag, D1
  100 000 geschriebene Zeilen/Tag, 5 GB; eine D1-Zeile darf 2 MB groß sein,
  der Worker lehnt Blöcke über 1,5 MB mit `413` ab.

Eine Änderung, die kommt, während ein Upload unterwegs ist, wird danach noch
hochgeladen. (Bis Dezember 2026 galt sie als erledigt und blieb liegen, bis
zufällig die nächste Änderung kam — `tests/unit/sync.mjs`.)

## Kalender Sophia & Leo (/kalender-mit-sophia)

Dieselbe Seite wie K, für Leo und Sophia gemeinsam; angezeigt als
„Kalender Sophia & Leo“ (Titel und Kopfzeile), die Adresse bleibt
`/kalender-mit-sophia`. Beide tragen ein; Leos
Termine aus /kalender kommen dazu, in eine Richtung.

**Eine Seite, zwei Modi.** `/kalender-mit-sophia/index.html` wird aus
`/kalender/index.html` erzeugt (`node kalender/tests/sophia-seite-erzeugen.mjs`)
und unterscheidet sich in `<html data-modus="sophia">`, im Titel, in der
fehlenden Reiterleiste und darin, dass Module und Stylesheet mit einem
Inhalts-Fingerabdruck geladen werden (`?v=…`, Module über eine Import-Map).
Letzteres, weil GitHub Pages Dateien zehn Minuten ungeprüft im Browser
liegen lässt: direkt nach einer Änderung lief sonst die neue Seite mit dem
alten `app.js`, das den Modus nicht kennt — mit allen Reitern und Leos
eigenem Kalender. Ein Test prüft, dass die Seite aktuell ist; nach jeder
Änderung an `/kalender/js/`, `kalender.css` oder `index.html` also neu
erzeugen. Der Code ist derselbe; `js/modus.js` liest den Modus und legt fest,
was sich unterscheidet:

- eigener Speicher `sophia.v1`, eigene Ansichts-Einstellungen `sophia.*`,
- eigener Block auf dem Server (`/s/sophia`), eigene Passphrase, eigener
  Schlüssel in IndexedDB (`sophia`) — beide Kalender können im selben Browser
  nebeneinander eingerichtet sein,
- nur die Seite K; keine Reiter, keine Aufgaben-Leiste (Aufgaben sind Leos).
  Auch Ziffern, `Strg+A` und eine Adresse wie `#aufgaben` führen immer zu K.

**Zugang.** Leo meldet sich mit `API_TOKEN` an (gilt für alle Blöcke), Sophia
mit `SOPHIA_TOKEN`, das der Worker **nur** für `/s/sophia` annimmt: ihr Gerät
kann Leos übrige Blöcke weder lesen noch überschreiben. Einrichten:

    cd kalender/worker
    npx wrangler secret put SOPHIA_TOKEN     # 32 Zufallsbytes, siehe wrangler.toml
    npx wrangler deploy

**Übernahme von Leos Terminen** (`js/sophia.js`). Läuft nur auf Geräten, auf
denen sie im Abgleich-Dialog eingeschaltet ist („Auf diesem Gerät meine
Termine aus /kalender übernehmen") — also auf Leos Geräten. Übernommen werden
nur die Kategorien **Wettkampf, Privat und DEADLINE** (`UEBERNOMMENE_KATEGORIEN`
in `js/sophia.js`, nach Namen verglichen, Groß-/Kleinschreibung egal — eine
Kategorie umzubenennen nimmt ihre Termine heraus), und davon keine Geburtstage
(Kategorie `geburtstag`, Geburtsjahr oder Kontakt-ID). Übernommen wird als
**bearbeitbare Kopien** mit fester ID `leo-<id>`:

- neu in /kalender → Kopie; in /kalender geändert → Kopie wird
  überschrieben, auch wenn sie im gemeinsamen Kalender bearbeitet war;
- unverändert in /kalender → Bearbeitungen im gemeinsamen Kalender bleiben;
- in /kalender gelöscht oder in eine andere Kategorie verschoben → Kopie weg;
- im gemeinsamen Kalender gelöscht → bleibt weg, bis der Termin in /kalender
  wieder geändert wird.

„Geändert" heißt: der Fingerabdruck der übernommenen Felder (Titel, Zeiten,
Ganztags, Kategorie, Notiz, Wiederholung, Ausnahmen) weicht von dem bei der
letzten Übernahme ab. Quelle ist Leos neuester Stand: vom Server, wenn Leos
eigener Abgleich auf dem Gerät eingerichtet und entsperrt ist, sonst der
Speicher dieses Browsers. Jede Übernahme notiert die Version dieses Standes;
ein Gerät mit älterem Stand übernimmt nichts, damit ein lange nicht geöffneter
Laptop keine neueren Änderungen mit alten überschreibt. Ein leerer /kalender
neben vorhandenen Kopien wird nicht als „alles gelöscht" gelesen. Ausgelöst
wird die Übernahme beim Öffnen (nach dem ersten Abgleich), bei jedem fremden
Stand vom Server, bei Änderungen in /kalender in einem anderen Tab, bei
Rückkehr ins Fenster und alle fünf Minuten.

**Konflikte.** Hier schreiben zwei Personen (und Leos Geräte bei jeder
Übernahme), „der Server gewinnt" würde regelmäßig einen Eintrag der anderen
Seite verschlucken. Deshalb vereint der gemeinsame Kalender bei einem
Konflikt und beim Holen mit noch nicht hochgeladenen eigenen Änderungen
**je Termin** (`js/zusammenfuehren.js`): Grundlage ist der zuletzt mit dem
Server geteilte Stand (`sophia.syncbasis`). Nur wer denselben Termin auf zwei
Geräten gleichzeitig ändert, verliert eine Fassung (die des Servers gilt, die
eigene landet als Sicherung im Browser). Der eigene Kalender bleibt bei der
alten Regel.

Bekannte Grenze: wird im gemeinsamen Kalender ein einzelner Termin aus einer
übernommenen Serie herausgelöst und ändert Leo später die Serie, steht dieser
Termin danach doppelt da (die Serie kommt mit Leos Ausnahmen zurück).

## Die Naht für später

`store.js` spricht die Persistenz ausschließlich über diese Methoden an:

    load()    -> Promise<state|null>
    save(s)   -> Promise<boolean>
    watch(cb) -> unsubscribe        (optional)

`LocalStorageAdapter` implementiert sie. Ein Server-Adapter — Backend auf
einem eigenen Rechner, Cloudflare Worker, was auch immer — implementiert
dieselben Methoden (`watch` dann als Polling oder SSE), und im übrigen Code
ändert sich nichts. Was ein solcher Adapter zusätzlich braucht und was
`LocalStorageAdapter` nicht leistet:

- **Konfliktbehandlung.** Zwei Geräte, die denselben Zustand schreiben,
  überschreiben einander. Nötig ist mindestens ein Versionsstempel pro
  Datensatz und eine Regel, was bei Kollision gewinnt.
- **Teilsynchronisation.** `save()` schreibt derzeit den gesamten Zustand.
  Bei wachsender Datenmenge sollte das auf einzelne Termine umgestellt
  werden.

## Bedienung

**Volle Titel** erscheinen, wenn der Zeiger rund eine Drittelsekunde über
einem Termin (Wochen-, Tages- und Monatsansicht, Ganztags-Leiste, Tagesliste
der Seitenleiste) oder über einem Eintrag der Wochen- und Tagesplanung
verweilt — aber nur dann, wenn der Text tatsächlich abgeschnitten ist. Passt
er in sein Element, bleibt der Kasten aus; sonst wäre jeder Zeigerweg über
den Kalender ein Flackern von Kästen. Das `title`-Attribut leistet das nicht:
seine Verzögerung ist nicht einstellbar, und über einem `<input>` — so sind
die Titel in der Planung umgesetzt — zeigt es den eingegebenen Wert gar
nicht. Auf Touchscreens bleibt die Einblendung aus, dort gibt es kein
Verweilen ohne Berührung. Die Aufgabenseite ist bewusst nicht dabei; sie
nachzuziehen wäre eine Zeile in `initTooltips`.

**Kategorien** ändern: Menü (⋯) → „Kategorien bearbeiten". Name und Farbe
wirken sofort auf alle Termine. Die Schriftfarbe auf ganztägigen Terminen —
der einzigen Stelle, an der Text auf der vollen Kategoriefarbe liegt — wird
je Farbe berechnet (`contrastText` in `views.js`): dunkle Schrift auf hellem
Grund, helle auf dunklem, je nachdem welche nach WCAG 2.1 den höheren
Kontrast hat. Gerechnet wird gegen die tatsächlich verwendeten Tinten
(`#111827` und `#ffffff`), nicht gegen reines Schwarz und Weiß — mit der
idealisierten Formel kippte die Entscheidung bei mittleren Farben wie Indigo
in die falsche Richtung. Ein Haarstrich innen macht sehr helle Flächen
gegen den Untergrund sichtbar. Beim Löschen wandern die betroffenen Termine
nach „Sonstiges"; diese eine Kategorie ist deshalb das Auffangbecken und
nicht löschbar. Alles rückgängig mit `Strg+Z`.

**Datum und Uhrzeit** sind reine Textfelder, kein `<input type="date">`.
Grund: das native Feld zerfällt in Teilfelder für Tag, Monat und Jahr mit je
eigenem Tab-Halt und bringt ein Kalendersymbol mit — für Tastatureingabe ist
beides im Weg. So ist jedes Feld genau ein Tab-Halt und die Reihenfolge lautet
Datum → Von → Bis → Kategorie.

Erkannt werden `23.09.2026`, `23.9.`, `23.9.26`, `2309`, `230926`, `23092026`,
`2026-09-23`, dazu `h`/`heute`, `m`/`morgen`, `g`/`gestern` und `+7`/`-1`.
Uhrzeit: `9`, `915`, `1415`, `14:15`, `14.15`. Beim Verlassen des Feldes wird
auf die kanonische Schreibweise normalisiert; was nicht lesbar ist, wird rot
markiert und **nicht** geraten — der Dialog bleibt dann offen.

## Aufgabenseite

Aufgaben haben **keine Uhrzeit**. Es sind dieselben Aufgaben wie in der
Seitenleiste der Kalenderseite — ein Datenbestand, zwei Zugänge. In der
Kalenderansicht selbst erscheinen sie bewusst nicht.

Zwei Zeigergesten, die nicht dasselbe tun:

- **Block ziehen** ändert die *Reihenfolge* — innerhalb eines Tages und in
  der Wochenansicht auch über Tagesgrenzen hinweg. Die Reihenfolge ist die
  geplante Abarbeitungsfolge.
- **Unteren Rand ziehen** ändert die *Höhe am Bildschirm*, gespeichert in
  `task.height` (34–400 px, in 2-px-Schritten). Die Höhe ist das Gewicht,
  das die Aufgabe bekommt; sie hat keine weitere Bedeutung für die Logik.

Erledigte Aufgaben stehen immer unter den offenen. Das erzwingt die
Sortierung beim Zeichnen (`(a.done - b.done) || (a.order - b.order)`), nicht
die abgelegte Reihenfolge — abhaken und wieder freigeben lässt eine Aufgabe
also an ihren alten Platz zurückkehren.

**Mehr Aufgaben als Platz:** die Liste scrollt, die Blöcke behalten ihre
Höhe. Das ist nicht selbstverständlich — in einem Spalten-Flexbereich ist
`flex-shrink: 1` die Voreinstellung, und damit wurden bisher alle Blöcke
zusammengedrückt, bis der Titel unter `overflow: hidden` verschwand. Jetzt
gilt `.tk-list > .tk { flex: 0 0 auto }`, die Liste läuft über, und
`overflow-y: auto` fängt den Überlauf ab. Zusätzlich hat jeder Block eine
CSS-Untergrenze von 34 px (= `MIN_TASK_HEIGHT`), damit auch ein von Hand
kleingezogener Block eine Titelzeile trägt. Die Tagesüberschrift klebt beim
Scrollen oben (`position: sticky`), das Eingabefeld für neue Aufgaben bleibt
unten stehen.

**Ziehen über den sichtbaren Rand hinaus:** nähert sich der Zeiger mit einem
Block in der Hand dem oberen oder unteren Rand der Liste, scrollt sie mit
(`js/dragscroll.js`). Die Geschwindigkeit wächst linear mit der Tiefe in der
56-px-Randzone — ein fester Wert fühlt sich entweder träge oder
unkontrollierbar an. Nach jedem wirksamen Scrollschritt wird der Platzhalter
neu einsortiert, obwohl sich der Zeiger nicht bewegt hat; am Listenende hört
die Animation von selbst auf. Dieselbe Mechanik hängt an der Planung.

**Einen Tag weiterschieben:** jeder Aufgabenblock trägt rechts ein `→`,
links vom Löschkreuz — die häufigere und harmlosere Handlung liegt näher am
Text. Die Aufgabe wandert auf den Folgetag und landet dort **am Ende**, nicht
an ihrer alten Stelle (`moveTask` mit `Number.MAX_SAFE_INTEGER`, das in der
Methode auf die Länge geklemmt wird). Beide Knöpfe erscheinen erst, wenn der
Zeiger über dem Block steht; auf Geräten ohne Hover (`@media (hover: none)`)
stehen sie dauerhaft. Rückgängig mit `Strg+Z`. Dass ein Klick darauf keine
Ziehbewegung auslöst, sorgt die Abfrage `e.target.closest('input, button')`
in `attachTaskInteractions`.

**Aufgaben aus dem Tagesplan:** in der Tagesansicht legt ein zweiter Knopf
(`+ n aus Tagesplan`) aus den Einträgen der Tagesplanung Aufgaben an — nach
Uhrzeit geordnet, hinter dem, was schon dasteht. Titel, die an diesem Tag
schon als Aufgabe stehen, werden übersprungen; zweimal drücken verdoppelt
also nicht. Der Knopf *liest* den Plan nur und löst die Kopier-Regel nicht
aus. Die so erzeugten Titel sind Vorschläge und tragen `draft: true`: beim
Hineinklicken wird der ganze Text markiert, man tippt darüber, ohne zu
löschen. Mit der ersten Änderung fällt die Marke, danach verhält sich das
Feld wie jedes andere. Dafür braucht es neben `focusin` auch `mouseup` mit
`preventDefault` — sonst zieht der Klick die Auswahl beim Loslassen wieder
auf eine Einfügemarke zusammen.

**Offene Aufgaben früherer Tage** holt in der Tagesansicht ein Knopf in der
Kopfzeile auf den angezeigten Tag — beschriftet mit der Anzahl, und nur
vorhanden, wenn es etwas zu holen gibt; ein Knopf, der meistens nichts tut,
erzieht dazu, ihn nicht mehr zu lesen. Erledigtes bleibt liegen, Späteres
auch. Die Geholten landen **hinter** dem, was am Zieltag schon steht, und
behalten untereinander ihre Reihenfolge (älterer Tag zuerst); ohne das
Neuvergeben von `order` kämen sie mit ihren alten Nummern an und mischten
sich willkürlich dazwischen. Rückgängig mit `Strg+Z`. Denselben Griff gibt
es in der Seitenleiste der Kalenderseite („↑ Offene Aufgaben früherer Tage
übernehmen"), beide rufen `store.carryOverOpenTasks`.

**Tagesansicht:** rechts neben den Aufgaben steht der **Tagesplan** als
reine Anzeige — dieselben Einträge wie auf der Tagesplanung (TA), ohne
Eingabefeld, ohne Löschknopf, ohne Ziehgriff, mit `readOnly` und
`tabindex="-1"`, damit die Felder nicht den Fokus nehmen und die
Tastenkürzel schlucken. Wichtig für die Kopier-Regel unten: das Anzeigen
*liest* nur (`dayPlanView`) und legt keinen eigenständigen Tagesplan an —
Hinsehen ist keine Änderung. In der Wochenansicht erscheint der Kasten
nicht; auf schmalen Fenstern rutscht er unter die Aufgaben.

## Zeiteingabe in der Planung

Die Zeitfelder eines Eintrags stehen in der Tab-Reihenfolge **Beginn → Ende →
Bezeichnung**. Damit das auch funktioniert, darf die Änderung nicht sofort
neu zeichnen: `change` feuert, während der Browser den Fokus gerade
weitergibt — wer darin die Liste neu aufbaut, zieht ihm das Zielfeld unter
den Fingern weg, und der Fokus landet am Dokumentanfang. Deshalb speichert
der Handler nur, und das Zeichnen liegt in `renderKeepingPlanFocus` auf dem
nächsten Durchlauf: dann steht der Fokus schon im Zielfeld, wir lesen ab, wo
er ist, zeichnen neu und setzen ihn samt Auswahlbereich auf dasselbe Feld
zurück — dasselbe Feld desselben Eintrags, auch wenn der inzwischen an einer
anderen Stelle steht.

Aus demselben Grund behalten die Spalten ihren Scrollstand: sie scrollen
einzeln (`.pl-list`, auf der Aufgabenseite `.tk-list`), und beim Neuzeichnen
entstehen sie neu und stünden wieder ganz oben — wer in einer langen Spalte
etwas löscht oder abhakt, landete sonst am Spaltenanfang. `renderKeepScroll`
merkt sich die Stände je Spaltenschlüssel und setzt sie danach zurück; die
drei Mutatoren der Planung und die Handler der Aufgabenseite zeichnen
darüber.

Denn sobald eine Zeit dasteht, rückt der Eintrag an seinen Platz im
Tagesablauf: `sortItems` sortiert die Liste, in der er liegt, nach Beginn
(Einträge ohne Zeit bleiben hinten). Das gilt in der Vorlage, im Wochenplan
und im Tagesplan gleichermaßen.

## Planung: drei Ebenen, jede eine Kopie

    Vorlage  --kopieren-->  Wochenplan  --kopieren-->  Tagesplan
    (versioniert)           (+ Kalendertermine)

Eine Ebene entsteht erst beim **ersten Eingriff**. Solange kein Wochenplan
angelegt ist, zeigt die Wochenplanung eine Vorschau aus Vorlage und
Kalender; solange kein Tagesplan angelegt ist, zeigt die Tagesplanung den
betreffenden Tag aus dem Wochenplan. Ab dem ersten Eingriff ist die Ebene
eigenständig — Änderungen wirken **nie** nach oben. Eine Änderung im
Wochenplan berührt weder Vorlage noch Kalender, eine Änderung im Tagesplan
nicht den Wochenplan.

### Vorlagen sind versioniert

Eine Vorlage wird nie überschrieben. Beim Bearbeiten gilt:

- Stammt die Vorlage von **heute**, wird sie direkt geändert.
- Ist sie **älter**, entsteht zuerst eine Kopie mit dem heutigen Datum, und
  geändert wird die Kopie. Die alte Fassung bleibt in der Auswahlliste.

Also **eine Fassung pro Bearbeitungstag**, nicht eine pro Tastendruck —
sonst hätte man nach einer Sitzung dutzende. Welche Fassung für eine Woche
gilt: die jüngste, deren Datum am Montag der Woche bereits zurückliegt;
über die Auswahlliste auch von Hand.

### Rückwege

- **Kalender übernehmen** zieht neu hinzugekommene Termine in einen bereits
  angelegten Wochenplan nach. Erkannt wird über `srcId` (Termin-ID plus
  Instanzdatum), es entstehen also keine Doppelten; eigene und geänderte
  Einträge bleiben unangetastet.
- **Woche zurücksetzen** und **Wieder aus Wochenplan holen** verwerfen die
  Kopie und schalten wieder auf die darüberliegende Ebene. Beides hängt am
  Rückgängig-Stapel.

Einträge tragen ihre Herkunft: durchgezogener Rand = selbst angelegt,
gestrichelt = aus der Vorlage, eingefärbt = aus dem Kalender.

## Matheplan und Trainingsplan

Zwei Wochenraster mit derselben Spaltenform wie die Wochenplanung. Der
entscheidende Unterschied zur Planung: **Was hier steht, sind echte
Kalendertermine**, keine Kopien. Ein Block im Matheplan ist ein Termin mit
`plan: { kind: 'mathe', … }`, eine Einheit im Trainingsplan einer mit
`plan: { kind: 'training', sport, intensity?, km? }`. Er steht sofort unter
K, wird mit abgeglichen, exportiert (als gewöhnlicher Termin) und lässt sich
dort verschieben; zurück im Raster ist er dann eben verschoben. Kein zweiter
Datenbestand, also nichts, was auseinanderlaufen könnte. Termine ohne `plan`
erscheinen in keinem der beiden Raster.

Neue Blöcke beginnen um 09:00 (Mathe, 90 min) bzw. 17:00 (Training, 60 min)
oder direkt im Anschluss an den letzten Eintrag desselben Tages. Kategorie:
`sport` für Training, sofern vorhanden, sonst die Standardkategorie.

### MP: Projektaufgaben aus /projekte

Rechts stehen die offenen Aufgaben laufender Projekte (Status `aktiv`) aus
`localStorage['projekte.state']`, früher Fälliges zuerst; ein Meilenstein
ohne Aufgaben zählt selbst als planbare Einheit. Ein Klick legt am gewählten
Tag einen Block mit dem Titel der Aufgabe und dem Verweis
(`projectId`, `milestoneId`, `taskId`, `projectTitle`) an. Ist die Aufgabe
auf /projekte inzwischen abgehakt, wird der Block durchgestrichen und mit
„erledigt" markiert — gelöscht wird er nicht, er war ja Arbeitszeit.

Die Brücke ist **nur lesend**. /projekte hat seinen eigenen Abgleich; ein
zweiter Schreiber auf denselben Schlüssel wäre eine Konfliktquelle ohne
Gewinn. Abhaken also weiterhin auf /projekte. Daraus folgt: der Kalender
sieht den Projektstand, den **dieses Gerät** zuletzt von /projekte geladen
hat. Auf einem Gerät, auf dem /projekte nie offen war, bleibt die Liste leer
(mit Hinweis). Ändert sich der Stand in einem anderen Tab, zieht die Liste
sofort nach (`storage`-Ereignis).

### TP: Einheiten, Ziele, Ist

Je Einheit Sportart (Laufen, Rad, Schwimmen, Kraft, Sonstiges — dieselben
Kategorien wie auf /training), Beginn, Dauer, Kilometer (nicht bei Kraft)
und Intensität locker / Schwelle / hart; ein zweiter Klick auf die gewählte
Intensität hebt sie auf. Über dem Raster eine Kachel je Sportart, die in
der Woche geplant, getan oder mit Ziel versehen ist: geplant / Ist in
Stunden, Kilometer, und gegen das Wochenziel (Minuten, in den Einstellungen
gespeichert und damit mit abgeglichen) eine Leiste in zwei Lagen — hell das
Geplante, satt das Getane.

Das **Ist** kommt aus den Aktivitäten der Trainingsseite: `trainingquelle.js`
importiert `/training/js/source.js` (gleiche Herkunft) und benutzt dessen
Manifest, Entschlüsselung und den dort in IndexedDB hinterlegten
Schlüssel. Der Kalender fragt **nie** nach der Passphrase. Ist auf diesem
Gerät kein Schlüssel hinterlegt („Merken" auf /training), zeigt TP
„gesperrt" mit Verweis auf /training; nach dem Entsperren dort genügt ein
Seitenwechsel, kein Neuladen. Das Ist wird nirgends gespeichert, es ist
abgeleitet. Neu geholt wird beim Wechsel auf TP und bei Rückkehr ins
Fenster, sofern das letzte Ergebnis kein Ist war oder älter als zehn
Minuten ist — beim gewöhnlichen Neuzeichnen nie.

Damit das funktioniert, sucht `source.js` seine Daten relativ zum **Modul**
(`new URL('../data/', import.meta.url)`), nicht mehr relativ zur Seite;
sonst hätte es aus /kalender/ heraus unter `/kalender/data/` gesucht. Für
/training selbst ändert das nichts.

Titel sind in beiden Rastern mehrzeilig (umbrechend), weil sieben Spalten
neben Aufgabenliste und Seitenleiste für einzeilige Felder zu schmal sind;
`Enter` schließt die Eingabe trotzdem ab.

## SS („Simple and Stupid")

Je Tag dieselben elf Kästen (Stand 16.12.2026). Links der Name, rechts die
Hinterlegung:

    Sonstiges      Sonstiges
    MR inkl. MA    Klo, Eisen, Zähne, Linsen, Morgenkraft, Kalte Dusche, Frühstück, Matheaufgaben
    Training F     Frühtraining, Duschen, Frühstück II
    Forschung 1    Forschungsprojekt 1
    Forschung 2    Forschungsprojekt 2
    Training M     Mittagstraining
    MP             Duschen, Mittagessen, Nachrichten & Organisatorisches, Tagesrückblick & Planung, Nap
    Lernblock 1    Tagesquiz, Paperwork
    Lernblock 2    Lektüre, Fächer
    Training A     Abendtraining
    AR             Soziale Zeit, Lesen

Der **Name** steht in der Tagesansicht klein oben im Kasten, in der
Wochenansicht in der linken Randspalte. Die **Hinterlegung** steht nur als
Platzhalter im Feld und verschwindet mit dem ersten Zeichen. Unten rechts in
jedem Kasten die **investierten Stunden**: `1,5`, `1.5`, `1:30`
(Stunden:Minuten) und `90min` werden gelesen, Unlesbares wird rot markiert und
nicht gespeichert. Summen je Tag (im Tageskopf), je Woche (oben rechts) und in
der Wochenansicht je Zeile (linke Randspalte).

Beim Umbau am 16.12.2026 haben die Kästen, die einem früheren entsprechen,
dessen Speicherschlüssel behalten; alte Einträge stehen also jetzt dort:
„MR inkl. T1 & L1" → MR inkl. MA, die beiden „Forschung" → Forschung 1/2,
„MP inkl. K/L" → MP, „AR inkl. T2" → AR, „Paper" → Lernblock 1,
„Lektüre" → Lernblock 2. Die drei Training-Kästen sind neu.

Tag- und Wochenansicht über den Umschalter oben oder `D` / `W`; ein Klick auf
einen Tageskopf der Woche öffnet diesen Tag. In der Woche ist es ein Raster
mit einer Zeile je Feld, damit gleiche Felder nebeneinanderstehen; die
Randspalte nennt den Namen.

Jeder Kasten wächst mit seinem Text, bis alles sichtbar ist — beim Tippen,
bei anderer Fensterbreite und auch dann, wenn die Webschrift (Inter) erst
nach dem ersten Zeichnen eintrifft und der Text dadurch öfter umbricht. Das
macht der Browser über `field-sizing: content`, wo er es kann; sonst misst
`app.js` und misst bei Größenänderung und beim Eintreffen der Schrift nach.
Dasselbe gilt für die Titel in MP und TP.
Damit der **Kasten** mitwächst und nicht nur das Textfeld darin, hat das
Raster `grid-auto-rows: max-content`. Mit `auto` blieben die Zeilen auf ihrer
Mindesthöhe stehen, sobald das Raster nicht ganz ins Fenster passte — also
gerade im Gebrauch, kaum aber in einem großen Testfenster.

Gespeichert wird beim Tippen (entprellt, 400 ms) und spätestens bei Seiten-
oder Tageswechsel und beim Schließen — nicht erst beim Verlassen des Feldes.
Zustand: `ss['YYYY-MM-DD'][feldId] = { text?, h? }`; leere Felder und Tage
werden entfernt. Die Felder stehen fest in `SS_FELDER` (`js/ss.js`):
Namen und Hinterlegungen dort frei änderbar, die IDs nicht (Speicherschlüssel).
Mit dem Tagebuch ist SS bewusst nicht verbunden.

## Tagebuchseite

Pro Tag: automatisch die Termine des Tages und die erledigten Aufgaben, dazu
die Datenfelder und ein Freitextfeld. Die Feldliste kommt aus
`DEFAULT_JOURNAL_SCHEMA` und wird beim Laden **neu aus der Vorgabe
aufgebaut**, nicht aus dem gespeicherten Stand ergänzt. Vorher wurden nur
neue Felder nachgetragen — eine umbenannte oder entfernte Zeile blieb auf
dem Gerät beim Alten stehen. Einen Editor für das Schema gibt es nicht, der
gespeicherte Abzug konnte also nur veralten.

Die Werte hängen an den Feld-IDs in `journal[datum].values`: eine entfernte
Zeile wird nur nicht mehr angezeigt, ihre Werte stehen weiter im Backup.
Umbenannt wird deshalb das **Label**, nie die ID — „Papervortrag" heißt seit
Oktober 2026 „Vortrag" und trägt weiter die ID `papervortrag`.

Feldtypen: `number` (Zahl mit Einheit), `scale5` (1–5, nochmaliges Tippen
löscht), `bool` (dreistufig: leer → ja → nein → leer), `text`, `numtext`
(Minutenzahl **und** eigenes Textfeld), `computed`.

Ein Feld mit `strip: true` steht im Kopfstreifen neben den Gesamtzeiten
statt in der Liste darunter — derzeit „Tagesevent" und „Glücksmoment".

Zwei Felder sind berechnet und deshalb nicht eingebbar — ein Summenfeld von
Hand zu pflegen führt zwangsläufig zum Auseinanderlaufen:

    Mathezeit = Paper + Forschung + Lehrbuchvortrag + Lektüre
                      + Zusätzliche Mathezeit
    Sportzeit = Sporteinheit 1..3 + 15 min (Kraft) + 5 min (Mobilisation)
                                  + 10 min (Dehnen)

„Anki" war bis Oktober 2026 Zeile und Summand; mit der Zeile ist auch der
Summand gegangen, sonst zählten alte Anki-Werte unsichtbar weiter.

**„Projekt" geht bewusst NICHT in die Mathezeit ein**, weil es in der
genannten Formel nicht vorkam. Falls das ein Versehen war, ist es eine Zeile
in `journal.js`.

Eingaben werden entprellt geschrieben (400 ms für Felder, 500 ms für den
Freitext) und beim Verlassen des Feldes sofort. Das Datum wird beim Tippen
festgehalten, nicht beim Schreiben — sonst landete eine noch offene Eingabe
im falschen Tag, wenn man inzwischen weiterblättert.

## Geburtstage aus Kontakten

Menü (⋯) → „Kontakt-Export wählen". Frisst Google CSV, andere CSV-Exporte mit
erkennbarer Geburtstags-Spalte, und vCard 3.0/4.0. Vor dem Schreiben kommt
eine Vorschau; nichts wird ohne Bestätigung angelegt, und `Strg+Z` macht den
Import rückgängig.

Was der Parser leistet:

- CSV nach RFC 4180 (Anführungszeichen, Kommas und Umbrüche im Feld),
  Trennzeichen-Erkennung (`,` `;` Tab), BOM- und UTF-16-Erkennung.
- Namen aus `Name` oder aus `First/Middle/Last Name`, ersatzweise `Organization`.
- vCard mit Zeilenfaltung, `FN`/`N`/`ORG`, `X-APPLE-OMIT-YEAR`.
- Datumsformen: `YYYY-MM-DD`, `YYYYMMDD`, `--MM-DD`, `--MMDD`, `TT.MM.JJJJ`,
  `TT.MM.`, und Schrägstrich-Notation **nur wenn eindeutig**.

Was er bewusst nicht leistet: `03/04/2001` wird nicht geraten. Solche Zeilen
erscheinen in der Vorschau als „mehrdeutig" und werden übersprungen.

Angelegt wird je Kontakt ein jährlicher ganztägiger Termin in der Kategorie
`geburtstag`. Die ID ist deterministisch aus Name und Datum abgeleitet, ein
zweiter Import verdoppelt also nicht, sondern meldet die Duplikate.

Zwei Entwurfsentscheidungen:

- **Alter.** Steht nicht im Titel, sondern wird beim Rendern aus `birthYear`
  und dem Jahr der jeweiligen Instanz berechnet. Im Titel wäre es für jedes
  Jahr außer einem falsch. Im ics-Export reist es als `X-BIRTH-YEAR` mit,
  das fremde Kalender ignorieren.
- **29. Februar.** Das Flag `rrule.leapFallback` klemmt den Tag in
  Nicht-Schaltjahren auf den 28. Ohne das Flag gilt weiter RFC 5545, wo
  die Instanz schlicht ausfällt.

## Bewusste Vereinfachungen

- **Zeitzonen.** Alle Zeitpunkte sind Wanduhrzeit des Geräts, ohne
  Zeitzonen-Angabe. Das vermeidet die gesamte UTC/DST-Fehlerklasse, heißt
  aber: auf Reisen verschieben sich Termine nicht mit.
- **RRULE.** Implementiert sind `FREQ` (DAILY/WEEKLY/MONTHLY/YEARLY),
  `INTERVAL`, `BYDAY` (nur bei WEEKLY), `COUNT`, `UNTIL`, `EXDATE`.
  Nicht implementiert: `BYMONTHDAY`, `BYSETPOS`, `BYMONTH`, positionale
  BYDAY-Angaben wie `-1SU`, mehrere `RRULE`s, `RDATE`, `WKST != MO`.
  Beim Import werden nicht interpretierbare Komponenten gezählt und
  gemeldet, nicht stillschweigend verschluckt.
- **Serientermine.** Eine einzelne Instanz zu verschieben oder zu ändern
  löst sie aus der Serie (`EXDATE` + eigenständiger Termin) statt einen
  Override-Mechanismus einzuführen. Das ist verlustfrei, erzeugt aber mit
  der Zeit lose Einzeltermine.
- **`COUNT` und `EXDATE`.** Eine ausgenommene Instanz verbraucht einen
  Zählschritt. Das entspricht RFC 5545 und ist nicht dasselbe wie
  „COUNT sichtbare Termine".

## Tests

Liegen seit November 2026 **im Repo** unter `tests/`:

    node tests/run.mjs          alles (startet selbst einen Server auf der Repo-Wurzel)
    node tests/run.mjs unit     nur ohne Browser

Derzeit: `unit/planmodell.mjs` (Plan-Angaben am Termin, Wochenziele,
Projektaufgaben, Trainings-Ist), `browser/planseiten.mjs` (MP und TP:
Reiter und Ziffern, Block aus Projektaufgabe, echte Termine unter K, Zeiten,
Löschen und Rückgängig, Fokus beim Tab, Umbruch der Titel, Kacheln, Ziele,
Intensität, Projektänderung aus einem zweiten Tab, gesperrt → entsperrt ohne
Neuladen, fehlende Fremddaten), `browser/echtequelle.mjs` (das echte Modul
von /training aus /kalender/ heraus: Daten gefunden, Zustand „gesperrt",
keine Anfragen unter `/kalender/data/`), `browser/wochenplan.mjs` (Fokus und
Scrollposition der Wochenplanung), `unit/ss.mjs` und `browser/ss.mjs`
(Stundeneingabe, Aufräumen leerer Felder, Import, Platzhalter, Speichern
beim Tippen, Neuladen direkt nach dem Tippen, Summen, Wochenraster,
Tastenkürzel), `browser/ss-schrift.mjs` (Feldhöhe bei spät eintreffender
Webschrift und in niedrigen Fenstern, mit und ohne `field-sizing`),
`unit/sophia.mjs`, `unit/zusammenfuehren.mjs`, `unit/sync.mjs`,
`unit/worker.mjs`, `unit/sophia-seite.mjs` und `browser/sophia.mjs`
(gemeinsamer Kalender: Übernahmeregeln, Drei-Wege-Abgleich, Upload während
laufender Anfrage, `SOPHIA_TOKEN` nur für `/s/sophia`, erzeugte Seite;
im Browser drei Geräte — Leos Laptop, Leos Handy, Sophia — gegen den echten
Worker-Code mit D1-Attrappe). Die Trainings-Ist-Prüfungen benutzen eine
Attrappe statt echter Daten (`setImporter`); entschlüsselt wird in keiner
Prüfung. Gegenproben: ohne den `storage`-Empfänger und mit dem alten Datenpfad
in `source.js` schlagen die zugehörigen Prüfungen fehl.

Die ältere, umfangreichere Sammlung (171 Einheiten- und 168 Browsertests:
Wiederholungsregeln, ics, Kontakte, Abgleich über zwei Browser-Kontexte mit
dem echten Worker-Code, Zwei-Fenster-Fall, Vorlagen-Versionierung, Drag &
Drop u. a.) lag nur im Arbeitsbereich einer Sitzung und ist mit diesem
verloren gegangen. Sie wird nach und nach hier neu aufgebaut.
