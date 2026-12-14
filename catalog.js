/*
 * Übungskatalog
 * =============
 * Alle Übungen sind gleichwertig. Der Wochenplan (Tage A, B, C) wird daraus
 * von generator.js zusammengestellt und in der App gespeichert.
 *
 * Übungen kannst du auch direkt in der App ändern:
 * Einstellungen → Übungskatalog (bearbeiten, hinzufügen, deaktivieren).
 * Änderungen hier in der Datei gelten als neuer Standard. Nach einer Änderung
 * in service-worker.js CACHE_VERSION um 1 erhöhen (siehe README).
 *
 * Felder
 *   id            feste ID; unter ihr wird der Verlauf gespeichert (nicht mehr ändern!)
 *   name          Anzeigename
 *   gruppe        Muskelgruppe: Rücken, Brust, Brust/Trizeps, Schulter,
 *                 hintere Schulter, Nacken, Trizeps, Bizeps, Beine, Core
 *   slot          Platz im Trainingstag (auch mehrere möglich, z. B. ['brust', 'arme']):
 *                 beine, brust, brust-oben, vertikal, horizontal, seitheben,
 *                 arme, ergaenzung, finisher
 *   saetze        Anzahl Arbeitssätze
 *   wdhMin/wdhMax Wiederholungsbereich (gleich = feste Zahl, z. B. 4 × 12)
 *   startgewicht  kg (null = keine Angabe)
 *   einheit       'gesamt' | 'pro Seite' | 'Körpergewicht'
 *   pauseSek      Pause zwischen den Sätzen in Sekunden
 *   typ           'grund' | 'isolation'
 *   hinweis       kurzer Text, wird beim Training angezeigt
 * Optional
 *   messung       'sek' = Zeit statt Wiederholungen (Plank)
 *   arbeitSek     Arbeitszeit pro Satz für die Dauerschätzung (Standard 45 Sek.)
 *   negativSaetze, negativGewicht   Negativsätze, die standardmäßig angezeigt werden (Bankdrücken)
 *   negativTipp, negativFaktor      eigener Tipp / Gewichtsfaktor für Negativsätze
 *                                   (sonst gilt der passende Tipp aus NEGATIV_TIPPS)
 *   maschine      true = Steigerung über die nächste Stufe an der Maschine
 *
 * Daten für den Plan-Generator (alles hier im Katalog pflegen; Zahlen und Zielwerte stehen in config.js)
 *   primaer       Muskelgruppen mit direkter Belastung (zählt je Satz mit Faktor 1,0).
 *                 Die erste ist der Belastungsschwerpunkt (bestimmt Tagesschwerpunkt und Reihenfolge).
 *   sekundaer     Muskelgruppen mit indirekter Belastung (zählt je Satz mit Faktor 0,5)
 *                 Schlüssel: brust, brust_oben, schulter_vorn, schulter_seitlich, schulter_hinten,
 *                 lat, ruecken_oben, trapez, unterer_ruecken, bizeps, trizeps, quadrizeps,
 *                 beinbeuger, gesaess, waden, core (Liste und Zielwerte: config.js)
 *   bewegung      Bewegungstyp, z. B. druecken_horizontal, ziehen_vertikal, kniebeuge (Liste: config.js)
 *   geraet        langhantel | kurzhantel | maschine | kabel | koerpergewicht (bestimmt die Wechselzeit)
 *   belastung     hoch | mittel | niedrig – schwer und/oder technisch anspruchsvoll = hoch
 * Optional
 *   wochenPflicht true = muss genau 1× pro Woche im Plan stehen (Pflichtregel; nur aktive Übungen zählen)
 *   einseitig     true = wird pro Seite ausgeführt (Arbeitszeit doppelt)
 *   aufbauSek     eigene Wechsel-/Aufbauzeit in Sekunden (sonst nach geraet)
 *   aufwaermSaetze  eigene Anzahl Aufwärmsätze (sonst nach belastung)
 * Fehlen primaer/sekundaer (z. B. bei selbst angelegten Übungen), leitet der Generator die Muskeln
 * aus der Gruppe ab; unvollständige Daten meldet catalogProblems() in analysis.js.
 */

const STANDARD_PAUSE = 120;
const HINWEIS_RUECKEN = 'Negativ langsam (ca. 3 Sek.)';

/*
 * Tipps für Negativsätze (nur die Absenkphase betonen). Welcher Tipp gilt,
 * ergibt sich aus der Übung (siehe negativArt in app.js); eine Übung kann mit
 * negativTipp / negativFaktor einen eigenen Tipp bekommen.
 * faktor: Anteil des letzten Arbeitsgewichts als Gewichtsvorschlag (null = kein Vorschlag)
 */
const NEGATIV_TIPPS = {
  frei_grund: {
    text: 'Nur die Absenkphase betonen: 4–5 Sek. kontrolliert ablassen, normal hochdrücken bzw. -ziehen. Mit leichtem Gewicht starten. Schwerer als dein Arbeitsgewicht nur mit Trainingspartner oder Sicherung.',
    faktor: 0.55,
  },
  kniebeugen: {
    text: 'Nur im Rack mit Sicherheitsablagen auf passender Höhe. 4–5 Sek. kontrolliert runter, Spannung halten, normal hoch. Leichtes Gewicht verwenden.',
    faktor: 0.5,
  },
  maschine: {
    text: 'Mit beiden Armen bzw. Beinen hochdrücken/-ziehen, mit einem Arm/Bein in 4–5 Sek. zurückführen (2 hoch, 1 runter). Alternative: normales Gewicht, nur sehr langsam zurück.',
    faktor: 0.55,
  },
  frei_iso: {
    text: 'Mit etwas Schwung oder Hilfe der anderen Hand in die Endposition, dann in 4–5 Sek. sauber ablassen. Schultern und Ellenbogen ruhig halten.',
    faktor: 0.75,
  },
  koerpergewicht: {
    text: 'Mit Sprung oder Bank in die Endposition, dann 4–6 Sek. langsam ablassen. Zuerst ohne Zusatzgewicht; erst wenn 5 saubere Wiederholungen klappen, wenig Zusatzgewicht nehmen.',
    faktor: null,
  },
  core: {
    text: 'Konzentriere dich auf das Zurückgehen: Beine bzw. Oberkörper in 4–5 Sek. langsam zurückführen, nicht fallen lassen.',
    faktor: 0.8,
  },
  halten: {
    text: 'Plank hat keine Absenkphase. Alternative: Body Saw – Körper in 4 Sek. langsam nach vorn schieben und wieder zurück. Haltezeit in Sekunden eintragen.',
    faktor: null,
  },
};

const KATALOG = [
  // ---------- Rücken ----------
  { id: 'rudern_grosse_maschine', name: 'Rudern große Maschine (freie Gewichte)', gruppe: 'Rücken', slot: 'horizontal', saetze: 4, wdhMin: 8, wdhMax: 10, startgewicht: 40, einheit: 'pro Seite', pauseSek: 120, typ: 'grund', hinweis: 'Untergriff, Handflächen zu dir', primaer: ['ruecken_oben'], sekundaer: ['lat', 'bizeps', 'schulter_hinten'], bewegung: 'ziehen_horizontal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'rudern_enger_griff', name: 'Rudern enger Griff', gruppe: 'Rücken', slot: 'horizontal', saetze: 4, wdhMin: 12, wdhMax: 12, startgewicht: 60, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['ruecken_oben'], sekundaer: ['lat', 'bizeps', 'schulter_hinten'], bewegung: 'ziehen_horizontal', geraet: 'kabel', belastung: 'mittel' },
  { id: 'rudern_kleine_maschine', name: 'Rudern kleine Maschine', gruppe: 'Rücken', slot: 'horizontal', saetze: 4, wdhMin: 12, wdhMax: 12, startgewicht: 50, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['ruecken_oben'], sekundaer: ['lat', 'bizeps', 'schulter_hinten'], bewegung: 'ziehen_horizontal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'rudern_einarmig_maschine', name: 'Rudern einarmig (Maschine)', gruppe: 'Rücken', slot: 'horizontal', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: 27.5, einheit: 'pro Seite', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['ruecken_oben'], sekundaer: ['lat', 'bizeps', 'schulter_hinten'], bewegung: 'ziehen_horizontal', geraet: 'maschine', belastung: 'mittel', einseitig: true },
  { id: 'langhantel_rudern', name: 'Langhantel-Rudern', gruppe: 'Rücken', slot: 'horizontal', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: 15, einheit: 'pro Seite', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['ruecken_oben'], sekundaer: ['lat', 'bizeps', 'schulter_hinten', 'unterer_ruecken'], bewegung: 'ziehen_horizontal', geraet: 'langhantel', belastung: 'hoch' },
  { id: 'kurzhantel_rudern', name: 'Kurzhantel-Rudern', gruppe: 'Rücken', slot: 'horizontal', saetze: 3, wdhMin: 12, wdhMax: 12, startgewicht: 20, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['ruecken_oben'], sekundaer: ['lat', 'bizeps', 'schulter_hinten'], bewegung: 'ziehen_horizontal', geraet: 'kurzhantel', belastung: 'mittel' },
  { id: 'rudern_brustauflage', name: 'Rudern mit Brustauflage', gruppe: 'Rücken', slot: 'horizontal', saetze: 3, wdhMin: 8, wdhMax: 12, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['ruecken_oben'], sekundaer: ['lat', 'bizeps', 'schulter_hinten'], bewegung: 'ziehen_horizontal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'klimmzuege', name: 'Klimmzüge', gruppe: 'Rücken', slot: 'vertikal', saetze: 3, wdhMin: 6, wdhMax: 8, startgewicht: null, einheit: 'Körpergewicht', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['lat'], sekundaer: ['ruecken_oben', 'bizeps'], bewegung: 'ziehen_vertikal', geraet: 'koerpergewicht', belastung: 'hoch' },
  { id: 'latziehen', name: 'Latziehen', gruppe: 'Rücken', slot: 'vertikal', saetze: 3, wdhMin: 8, wdhMax: 10, startgewicht: 35, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: 'Daumen vor die Stange', maschine: true, primaer: ['lat'], sekundaer: ['ruecken_oben', 'bizeps'], bewegung: 'ziehen_vertikal', geraet: 'kabel', belastung: 'mittel' },
  { id: 'lat_maschine', name: 'Lat-Maschine', gruppe: 'Rücken', slot: 'vertikal', saetze: 3, wdhMin: 8, wdhMax: 10, startgewicht: 42.5, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', maschine: true, primaer: ['lat'], sekundaer: ['ruecken_oben', 'bizeps'], bewegung: 'ziehen_vertikal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'high_row', name: 'High Row', gruppe: 'Rücken', slot: 'vertikal', saetze: 4, wdhMin: 8, wdhMax: 10, startgewicht: 35, einheit: 'pro Seite', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['lat'], sekundaer: ['ruecken_oben', 'bizeps', 'schulter_hinten'], bewegung: 'ziehen_vertikal', geraet: 'maschine', belastung: 'mittel' },

  // ---------- Brust ----------
  { id: 'bankdruecken', name: 'Bankdrücken', gruppe: 'Brust', slot: 'brust', saetze: 3, wdhMin: 8, wdhMax: 8, startgewicht: 70, einheit: 'gesamt', pauseSek: 150, typ: 'grund', hinweis: 'Pause 2:30 min. Danach 2 Negativsätze mit 15 kg, sehr langsam.', negativSaetze: 2, negativGewicht: 15,
    negativTipp: 'Mit 15 kg sehr langsam ablassen (5–6 Sek. bis zur Brust), Schulterblätter zusammen, Spannung halten, normal hochdrücken.',
    primaer: ['brust'], sekundaer: ['schulter_vorn', 'trizeps'], bewegung: 'druecken_horizontal', geraet: 'langhantel', belastung: 'hoch' },
  { id: 'brustpresse_maschine', name: 'Brustpresse Maschine', gruppe: 'Brust', slot: 'brust', saetze: 3, wdhMin: 8, wdhMax: 12, startgewicht: 50, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: 'bis 55 kg', maschine: true, primaer: ['brust'], sekundaer: ['schulter_vorn', 'trizeps'], bewegung: 'druecken_horizontal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'brustpresse_frei_schraeg', name: 'Brustpresse frei, schräger Sitz', gruppe: 'Brust', slot: 'brust', saetze: 3, wdhMin: 8, wdhMax: 12, startgewicht: 35, einheit: 'pro Seite', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['brust'], sekundaer: ['brust_oben', 'schulter_vorn', 'trizeps'], bewegung: 'druecken_horizontal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'brustpresse_frei_gerade', name: 'Brustpresse frei, gerader Sitz', gruppe: 'Brust', slot: 'brust', saetze: 3, wdhMin: 8, wdhMax: 12, startgewicht: 25, einheit: 'pro Seite', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['brust'], sekundaer: ['schulter_vorn', 'trizeps'], bewegung: 'druecken_horizontal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'schraegbank_kh', name: 'Schrägbankdrücken', gruppe: 'Brust', slot: 'brust-oben', saetze: 3, wdhMin: 8, wdhMax: 10, startgewicht: 15, einheit: 'pro Seite', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['brust_oben', 'brust'], sekundaer: ['schulter_vorn', 'trizeps'], bewegung: 'druecken_schraeg', geraet: 'kurzhantel', belastung: 'mittel' },
  { id: 'dips_enges_bd', name: 'Dips', gruppe: 'Brust/Trizeps', slot: ['brust', 'arme'], saetze: 4, wdhMin: 10, wdhMax: 12, startgewicht: null, einheit: 'Körpergewicht', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['brust', 'trizeps'], sekundaer: ['schulter_vorn'], bewegung: 'dip', geraet: 'koerpergewicht', belastung: 'hoch' },
  { id: 'butterfly', name: 'Butterfly', gruppe: 'Brust', slot: 'ergaenzung', saetze: 3, wdhMin: 12, wdhMax: 12, startgewicht: 65, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['brust'], sekundaer: ['schulter_vorn'], bewegung: 'fliegende', geraet: 'maschine', belastung: 'niedrig' },

  // ---------- Schulter ----------
  { id: 'seitheben_maschine', name: 'Seitheben Maschine', gruppe: 'Schulter', slot: 'seitheben', saetze: 3, wdhMin: 12, wdhMax: 12, startgewicht: 45, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['schulter_seitlich'], sekundaer: [], bewegung: 'abduktion', geraet: 'maschine', belastung: 'niedrig' },
  { id: 'seitheben_kh', name: 'Seitheben Kurzhantel', gruppe: 'Schulter', slot: 'seitheben', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: 7, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', primaer: ['schulter_seitlich'], sekundaer: [], bewegung: 'abduktion', geraet: 'kurzhantel', belastung: 'niedrig' },
  { id: 'seitheben_kabel', name: 'Seitheben Seilzug', gruppe: 'Schulter', slot: 'seitheben', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: 5, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: 'Ellenbogen raus, nicht zu hoch. Bereich 2,5–5,5 kg.', maschine: true, primaer: ['schulter_seitlich'], sekundaer: [], bewegung: 'abduktion', geraet: 'kabel', belastung: 'niedrig' },
  { id: 'schulterdruecken_kh', name: 'Schulterdrücken (Kurzhantel)', gruppe: 'Schulter', slot: 'ergaenzung', saetze: 3, wdhMin: 8, wdhMax: 10, startgewicht: 20, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['schulter_vorn'], sekundaer: ['schulter_seitlich', 'trizeps'], bewegung: 'druecken_vertikal', geraet: 'kurzhantel', belastung: 'mittel' },
  { id: 'schultermaschine', name: 'Schultermaschine', gruppe: 'Schulter', slot: 'ergaenzung', saetze: 3, wdhMin: 10, wdhMax: 10, startgewicht: 35, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', maschine: true, primaer: ['schulter_vorn'], sekundaer: ['schulter_seitlich', 'trizeps'], bewegung: 'druecken_vertikal', geraet: 'maschine', belastung: 'mittel' },
  { id: 'reverse_butterfly', name: 'Reverse Butterfly', gruppe: 'hintere Schulter', slot: 'ergaenzung', saetze: 3, wdhMin: 12, wdhMax: 12, startgewicht: 42.5, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['schulter_hinten'], sekundaer: ['ruecken_oben'], bewegung: 'abduktion_horizontal', geraet: 'maschine', belastung: 'niedrig' },
  { id: 'face_pulls', name: 'Face Pulls', gruppe: 'hintere Schulter', slot: 'ergaenzung', saetze: 3, wdhMin: 15, wdhMax: 15, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['schulter_hinten'], sekundaer: ['ruecken_oben'], bewegung: 'abduktion_horizontal', geraet: 'kabel', belastung: 'niedrig' },
  { id: 'schulterzucken_kh', name: 'Schulterzucken Kurzhantel', gruppe: 'Nacken', slot: 'ergaenzung', saetze: 3, wdhMin: 12, wdhMax: 12, startgewicht: 22, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', primaer: ['trapez'], sekundaer: ['ruecken_oben'], bewegung: 'schulterzucken', geraet: 'kurzhantel', belastung: 'niedrig' },

  // ---------- Trizeps ----------
  { id: 'trizeps_seilzug', name: 'Trizepsdrücken Seilzug', gruppe: 'Trizeps', slot: 'arme', saetze: 3, wdhMin: 12, wdhMax: 12, startgewicht: 26.25, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['trizeps'], sekundaer: [], bewegung: 'ellenbogen_strecken', geraet: 'kabel', belastung: 'niedrig' },
  { id: 'kh_ueberkopf_trizeps', name: 'Kurzhantel über Kopf', gruppe: 'Trizeps', slot: 'arme', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: 'optional 4 Sätze', primaer: ['trizeps'], sekundaer: [], bewegung: 'ellenbogen_strecken', geraet: 'kurzhantel', belastung: 'niedrig' },
  { id: 'trizeps_ueberkopf', name: 'Trizepsdrücken überkopf (Kabel)', gruppe: 'Trizeps', slot: 'arme', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['trizeps'], sekundaer: [], bewegung: 'ellenbogen_strecken', geraet: 'kabel', belastung: 'niedrig' },

  // ---------- Bizeps ----------
  { id: 'curls_21er', name: '21er-Curls Langhantel', gruppe: 'Bizeps', slot: 'arme', saetze: 3, wdhMin: 21, wdhMax: 21, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '7 unten, 7 oben, 7 komplett', arbeitSek: 75, primaer: ['bizeps'], sekundaer: [], bewegung: 'ellenbogen_beugen', geraet: 'langhantel', belastung: 'niedrig' },
  { id: 'kh_curls_brust', name: 'Kurzhantel-Curls zur Brust', gruppe: 'Bizeps', slot: 'arme', saetze: 3, wdhMin: 24, wdhMax: 24, startgewicht: 12, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '12 pro Arm', primaer: ['bizeps'], sekundaer: [], bewegung: 'ellenbogen_beugen', geraet: 'kurzhantel', belastung: 'niedrig' },
  { id: 'schraegbank_curls', name: 'Schrägbank-Curls', gruppe: 'Bizeps', slot: 'arme', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', primaer: ['bizeps'], sekundaer: [], bewegung: 'ellenbogen_beugen', geraet: 'kurzhantel', belastung: 'niedrig' },
  { id: 'hammer_curls', name: 'Hammer Curls', gruppe: 'Bizeps', slot: 'arme', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', primaer: ['bizeps'], sekundaer: [], bewegung: 'ellenbogen_beugen', geraet: 'kurzhantel', belastung: 'niedrig' },

  // ---------- Beine ----------
  { id: 'kniebeugen', name: 'Kniebeugen', gruppe: 'Beine', slot: 'beine', saetze: 3, wdhMin: 6, wdhMax: 8, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['quadrizeps', 'gesaess'], sekundaer: ['beinbeuger', 'unterer_ruecken'], bewegung: 'kniebeuge', geraet: 'langhantel', belastung: 'hoch', wochenPflicht: true },
  { id: 'rumaenisches_kh', name: 'Rumänisches Kreuzheben', gruppe: 'Beine', slot: 'beine', saetze: 3, wdhMin: 8, wdhMax: 10, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['beinbeuger', 'gesaess'], sekundaer: ['unterer_ruecken'], bewegung: 'huefte_strecken', geraet: 'langhantel', belastung: 'hoch', wochenPflicht: true },
  { id: 'beinpresse', name: 'Beinpresse', gruppe: 'Beine', slot: 'beine', saetze: 3, wdhMin: 10, wdhMax: 12, startgewicht: null, einheit: 'gesamt', pauseSek: 120, typ: 'grund', hinweis: '', primaer: ['quadrizeps', 'gesaess'], sekundaer: [], bewegung: 'kniebeuge', geraet: 'maschine', belastung: 'mittel', wochenPflicht: true },
  { id: 'beinstrecker', name: 'Beinstrecker', gruppe: 'Beine', slot: 'finisher', saetze: 3, wdhMin: 10, wdhMax: 10, startgewicht: 26, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['quadrizeps'], sekundaer: [], bewegung: 'knie_strecken', geraet: 'maschine', belastung: 'niedrig' },
  { id: 'wadenmaschine', name: 'Wadenmaschine', gruppe: 'Beine', slot: 'finisher', saetze: 3, wdhMin: 15, wdhMax: 15, startgewicht: 37.5, einheit: 'gesamt', pauseSek: 120, typ: 'isolation', hinweis: '', maschine: true, primaer: ['waden'], sekundaer: [], bewegung: 'waden_heben', geraet: 'maschine', belastung: 'niedrig' },

  // ---------- Core (Pause 1:00 min) ----------
  { id: 'hanging_leg_raises', name: 'Hanging Leg Raises', gruppe: 'Core', slot: 'finisher', saetze: 3, wdhMin: 10, wdhMax: 15, startgewicht: null, einheit: 'Körpergewicht', pauseSek: 60, typ: 'isolation', hinweis: '', primaer: ['core'], sekundaer: [], bewegung: 'rumpf_beugen', geraet: 'koerpergewicht', belastung: 'niedrig' },
  { id: 'cable_crunches', name: 'Cable Crunches', gruppe: 'Core', slot: 'finisher', saetze: 3, wdhMin: 12, wdhMax: 15, startgewicht: null, einheit: 'gesamt', pauseSek: 60, typ: 'isolation', hinweis: '', maschine: true, primaer: ['core'], sekundaer: [], bewegung: 'rumpf_beugen', geraet: 'kabel', belastung: 'niedrig' },
  { id: 'plank', name: 'Plank', gruppe: 'Core', slot: 'finisher', saetze: 3, wdhMin: 45, wdhMax: 60, startgewicht: null, einheit: 'Körpergewicht', pauseSek: 60, typ: 'isolation', hinweis: '', messung: 'sek', primaer: ['core'], sekundaer: [], bewegung: 'rumpf_halten', geraet: 'koerpergewicht', belastung: 'niedrig' },
];

if (typeof module !== 'undefined') module.exports = { KATALOG, STANDARD_PAUSE, HINWEIS_RUECKEN, NEGATIV_TIPPS };
