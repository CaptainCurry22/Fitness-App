# Trainings-Tracker (PWA)

Offline-fähiger Trainings-Tracker für das Ganzkörpertraining A → B → C fürs iPhone.
Der Wochenplan wird aus einem Übungskatalog nach festen Regeln zusammengemischt.
Reines HTML, CSS und JavaScript: kein Framework, kein Build-Schritt, keine externen Anfragen.
Alle Daten bleiben auf dem Gerät (IndexedDB).

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Oberfläche |
| `styles.css` | Design (Hell/Dunkel über CSS-Variablen) |
| `catalog.js` | **Übungskatalog** (Standardwerte aller Übungen) |
| `config.js` | **Zentrale Konfiguration**: Volumenziele je Muskel, Satzäquivalente, Dauermodell, Gewichte der Qualitätsbewertung, Suche, Tauschlogik |
| `analysis.js` | Bewertung und Diagnose eines Plans (Volumen, Dauer, Regeneration, Qualität) |
| `generator.js` | Plan-Generator (Kandidatensuche, Kürzen, Reparatur, Tauschvorschläge) |
| `app.js` | App-Logik |
| `tests/generator.test.js` | Unit-Tests für die Regeln (`node --test tests/generator.test.js`) |
| `service-worker.js` | Offline-Cache |
| `manifest.webmanifest` | App-Name, Icons, Vollbild-Modus |
| `icons/` | App-Icons (180, 192, 512 px) |
| `fonts/` | Barlow Condensed (lokal, SIL Open Font License) |

## Lokal testen

```bash
python3 -m http.server 8000
```

Dann <http://localhost:8000> öffnen.

## Auf GitHub Pages veröffentlichen (kostenlos)

1. Auf GitHub das Repository öffnen und sicherstellen, dass alle Dateien auf dem Branch `main` liegen.
   Falls sie auf einem anderen Branch liegen: Pull Request öffnen und in `main` mergen.
2. Im Repository auf **Settings → Pages** gehen.
3. Unter **Build and deployment** bei **Source** „Deploy from a branch“ wählen.
4. Bei **Branch** `main` und den Ordner `/ (root)` auswählen und **Save** klicken.
5. Ein bis zwei Minuten warten. Oben auf der Seite erscheint die Adresse, z. B.
   `https://DEIN-NAME.github.io/Fitness-App/`.
   GitHub Pages ist bei privaten Repositories nur mit einem bezahlten Plan verfügbar.
   Mit dem kostenlosen Plan muss das Repository daher **öffentlich** sein.
   Deine Trainingsdaten landen trotzdem nie auf GitHub, sie bleiben auf dem iPhone.

## Auf dem iPhone installieren

1. Die Adresse aus Schritt 5 in **Safari** öffnen (nicht in Chrome oder einem anderen Browser).
2. Unten auf das **Teilen-Symbol** tippen (Quadrat mit Pfeil nach oben).
3. Nach unten scrollen und **„Zum Home-Bildschirm“** wählen.
4. Den Namen ggf. anpassen und **„Hinzufügen“** tippen.
5. Die App einmal **mit Internetverbindung** vom Home-Bildschirm öffnen. Dabei werden alle Dateien
   für die Offline-Nutzung gespeichert. Danach funktioniert sie auch ohne Netz im Fitnessstudio.

## Wochenplan und Übungskatalog

**Plan neu mischen** (Training → Tagesübersicht) verteilt die Übungen aus dem Katalog neu auf die Tage A, B und C.
Du siehst erst eine Vorschau („Übernehmen“ / „Nochmal mischen“), danach lässt sich das letzte Mischen mit **Rückgängig** zurücknehmen.
Der Plan bleibt gespeichert, bis du wieder mischst.

- **Tauschen:** Übung in der Tagesübersicht antippen → jede andere Übung derselben Kategorie wählen.
  Steht sie schon an einem anderen Tag, wird dort direkt getauscht. Danach passt die App die übrigen Tage
  automatisch an, damit die Wochenregeln wieder stimmen (z. B. wandert Schrägbankdrücken an einen anderen Tag).
  Bei jeder Option steht, was sich dadurch zusätzlich ändert. Angepinnte Übungen bleiben unverändert.
- **Anpinnen:** Stecknadel antippen → die Übung bleibt beim nächsten Mischen an ihrem Tag.

### Wie der Generator arbeitet (Version 2.2)

Alle Zahlen stehen in `config.js`, die Muskel- und Bewegungsdaten je Übung in `catalog.js`.
Im Generator stehen keine Übungsnamen oder feste Übungslisten.

**Muskelmodell.** Jede Übung hat `primaer` (Hauptmuskeln, der erste ist der Belastungsschwerpunkt) und `sekundaer`
(Hilfsmuskeln) sowie `bewegung`, `geraet` und `belastung`. Ein Satz zählt für den Hauptmuskel 1,0 und für Hilfsmuskeln 0,5
Satzäquivalente (`satzaequivalent` in `config.js`). Wochenvolumen und direktes Volumen werden je Muskel getrennt geführt;
Arme zählen indirekte Last (z. B. Trizeps beim Drücken), aber nicht gleichwertig zur direkten. Schulter ist in vordere,
seitliche und hintere Anteile getrennt. Fehlen Muskeldaten, wird der Muskel aus der `gruppe` abgeleitet
(`gruppenStandard`); `Generator.catalogProblems()` listet unvollständige Einträge.

**Zielbereiche** (Satzäquivalente pro Woche, Richtwerte für 3 Ganzkörper-Einheiten, erfahrener Trainierender), `min`/`max`,
dazu `direktMin` und `frequenzMin` je Muskel. Beispiele: Brust 10–20, Rücken-Latissimus 10–20, Bizeps/Trizeps 10–22
(mind. 6 direkt), Quadrizeps 8–20, seitliche Schulter 8–20, hintere Schulter 6–16, Core 6–14.
Zu wenig und zu viel werden bestraft, Überschneidungen von Hilfsmuskeln (z. B. Trizeps nach schwerem Drücken) mitgezählt.

**Pflichtregeln** (immer erfüllt, sonst wird der Plan nie als gültig geliefert):
alle Übungen mit `wochenPflicht` im Katalog (Kniebeugen, Rumänisches Kreuzheben, Beinpresse) genau 1× pro Woche,
jeden Tag eine Seitheben-Variante, Schrägbank (Slot `brust-oben`) mindestens 1×, Bizeps und Trizeps direkt vorhanden
(Dips zählen), keine Übung doppelt, jeder Tag 45–75 Minuten inkl. Aufwärmen.
**Wünsche** (Gewichte in `config.js`): hintere Schulter ≥ 6 Satzäquivalente, eine vertikale Drückbewegung (Schulterdrücken
oder Maschine), 2× Core.

**Tagesaufbau.** Die sieben Positionen (Beine, Brust, Rücken vertikal/horizontal, Seitheben, Arme/Ergänzung, Finisher) bleiben
als Auswahlrahmen erhalten, die Reihenfolge am Tag ist aber nicht mehr starr: schwere Grundübungen zuerst, dann der Tagesfokus
(Region des Hauptmuskels), große vor kleinen Muskeln, Isolation danach, Finisher/Core am Ende. Zusatzübungen (Arme, Ergänzung)
werden nur ergänzt, wenn sie die Qualität spürbar verbessern; ist das Volumen schon ausreichend, bleibt der Tag kürzer.

**Dauer.** Arbeitszeit = Wiederholungen × ca. 3,2 Sek. + Satz-Setup; Pausen nur *zwischen* den Sätzen; Wechsel/Aufbau je Geräteart;
allgemeines Aufwärmen 5 min plus Aufwärmsätze für die ersten schweren Übungen eines Muskels. Ziel 60–65 min, harte Grenze 75 min.
Zu lange Tage werden in dieser Reihenfolge gekürzt: (1) unnötige Zusatzübungen, (2) Sätze (nie unter 3 bei Grundübungen
bzw. 2 bei Isolation), (3) optionale Übungen mit dem geringsten Volumenverlust, (4) entbehrliche Nicht-Pflichtübungen.

**Qualitätsbewertung (0–100).** Gewichtet aus Volumen 26 %, Frequenz 14 %, Regeneration 14 %, Dauer 12 %, Wünsche 12 %,
Bewegungsmuster 10 %, Reihenfolge 6 %, Balance Drücken:Ziehen 6 %. Abwechslung wirkt nur als Faktor (höchstens −10 %) und kann
eine schlechte Struktur nie ausgleichen. Pflichtverstöße stehen weit vor der Qualität (`score = 1000 × Pflichtfehler + (100 − Qualität)`).
Der Generator probiert bis zu 60 Startpläne (ohne Duplikate), verbessert die besten per Hill-Climbing und wählt den besten.
Nur bei praktisch gleichwertigen Ergebnissen (Δ ≤ 0,15) entscheidet der Zufall. Gelingt kein gültiger Plan, meldet `generate`
das als Hinweis (`meldungen`) statt still einen ungültigen Plan zu liefern.

**Abwechslung und Kontinuität.** Neue Übungen werden nicht automatisch bevorzugt; angestrebt ist ein Anteil von 30–70 % neuer
Übungen gegenüber dem vorherigen Plan. Eine Übung wird nicht nur deshalb getauscht, weil sie im letzten Plan stand.
Angepinnte Übungen zählen nicht in die Abwechslung und bleiben immer.

**Tauschen.** Die Tauschliste zeigt alle aktiven Übungen, die auf die Position passen, nach Ähnlichkeit sortiert
(Bewegung, Typ, Haupt-/Hilfsmuskeln, Gerät, Belastung). Nach jedem Tausch wird die ganze Woche neu geprüft und mit möglichst
wenigen Änderungen an anderen Tagen repariert; pro Option stehen Qualität, Veränderung und „Vergleichbare Übung“ bzw. „Andere Bewegung“.

**Plan-Analyse.** Training → **Plan-Analyse** zeigt Qualität, Zeit pro Tag, Volumen je Muskel (direkt/indirekt, Richtbereich,
Frequenz), Regeln/Wünsche und Hinweise. Alle Werte sind Richtwerte, keine exakten physiologischen Grenzen.
Im Code: `Generator.diagnose(plan, katalog, vorherigerPlan)`.

### Grenzen und Empfehlungen zum Katalog

- Im Katalog gibt es nur Rumänisches Kreuzheben für die hintere Oberschenkelmuskulatur (kein Beinbeuger-Curl). Der Generator erfindet
  keine Übungen; eine Curl-Übung im Katalog würde das Volumen sofort verbessern. Waden haben kein Wochenminimum.
- Der Generator senkt Sätze nur gegenüber dem Katalogwert, er erhöht sie nicht (Erweiterungspunkt `saetzeMax`).
- Abwechslung über mehrere Wochen: gespeichert sind nur der aktuelle und der vorherige Plan.
- Eigene Übungen aus der App brauchen Hauptmuskel, Bewegung, Gerät und Belastung (Formular „Muskeln und Belastung“);
  ohne diese Angaben wird nach Gruppe geschätzt.
- Widersprüchliche Vorgaben (z. B. mehr `wochenPflicht`-Übungen für eine Position als Plätze) meldet `Generator.machbarkeit()`.
- Bestehende Pläne und Trainingsdaten bleiben unverändert; ältere Pläne werden mit den neuen Regeln bewertet (Mindestdauer 45 min,
  damit gespeicherte Pläne keine falschen Warnungen bekommen).

### Negativsätze

Bei jeder Übung fügt **+ Negativsatz** einen Negativsatz hinzu (nur die Absenkphase betont).
Dazu erscheint ein Tipp zur Ausführung und ein Gewichtsvorschlag, passend zur Übung
(freie Grundübung, Maschine, Kurzhantel-Isolation, Körpergewicht, Core). Die Tipps stehen in `catalog.js`
(`NEGATIV_TIPPS`); im Übungskatalog der App kannst du pro Übung einen eigenen Tipp hinterlegen.
Negativsätze werden getrennt geführt: eigene Zeile im Verlauf, eigener „Zuletzt negativ“-Wert,
eigene Auswertung unter Fortschritt („Negativsätze“). Für Progression und Höchstgewicht zählen nur die Arbeitssätze.

### Übungen ändern

Am einfachsten direkt in der App: **Einstellungen → Übungskatalog**. Dort kannst du Übungen bearbeiten, hinzufügen und deaktivieren.
Diese Änderungen bleiben auf dem iPhone gespeichert und sind im Export enthalten. Sie wirken beim nächsten Mischen.

Im Formular lassen sich auch Hauptmuskel, Hilfsmuskeln, Bewegung, Gerät und Belastung einstellen. Die Standardwerte stehen in `catalog.js`; die Felder sind oben in der Datei erklärt.
**Ändere die `id` einer Übung nicht**, sonst ist ihr bisheriger Verlauf nicht mehr mit ihr verknüpft.

### Wichtig nach jeder Änderung an einer Datei

In `service-worker.js` die Zahl bei `const CACHE_VERSION = …;` um eins erhöhen, committen und pushen.
Sonst zeigt das iPhone weiter die zwischengespeicherte alte Version.
Beim nächsten Öffnen mit Internet lädt die App die neue Version und startet einmal neu.

## Datensicherung

**Einstellungen → Daten exportieren** erzeugt eine JSON-Datei, die du über das Teilen-Menü
z. B. in „Dateien“ oder iCloud Drive sicherst. **Daten importieren** stellt ein Backup wieder her.
Dabei werden die aktuellen Daten auf dem Gerät ersetzt.

Sichere regelmäßig: Wird die App vom Home-Bildschirm gelöscht, löscht iOS auch ihre Daten.

Beim Update auf Version 2 hat die App deine Daten automatisch migriert und vorher ein Backup angelegt.
Du findest es unter **Einstellungen → Automatisches Backup … (vor dem Update) sichern**.

## Hinweise zu iOS

- **Vibration** gibt es in Safari auf dem iPhone nicht. Am Ende der Pause gibt es deshalb einen Ton und eine Animation.
  Den Ton hörst du nur, wenn das iPhone nicht stummgeschaltet ist und die App im Vordergrund läuft.
- Läuft die App im Hintergrund, pausiert iOS sie. Der Timer rechnet beim Zurückkehren richtig weiter,
  kann im Hintergrund aber nicht klingeln.
