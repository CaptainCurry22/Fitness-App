/*
 * Zentrale Konfiguration des Plan-Generators
 * ==========================================
 * Alle Zahlen, mit denen der Generator rechnet, stehen NUR hier:
 * Satzäquivalente, Wochen-Zielbereiche je Muskelgruppe, Gewichte der Qualitätsbewertung,
 * Zeitparameter und Suchgrenzen. Die Übungen selbst (und welche Muskeln sie belasten)
 * stehen in catalog.js.
 *
 * Die Werte sind Richtwerte für einen erfahrenen Trainierenden mit 3 Ganzkörper-Einheiten
 * pro Woche (Muskelaufbau bei gleichzeitiger Fettreduktion), keine starren Grenzwerte.
 * Nach einer Änderung in service-worker.js CACHE_VERSION um 1 erhöhen (siehe README).
 */
(function (root) {
  'use strict';

  const CONFIG = {
    tage: ['A', 'B', 'C'],

    /* ---------- Satzäquivalente ----------
     * Ein Arbeitssatz zählt für die Muskelgruppen, die die Übung in catalog.js als
     * primär bzw. sekundär nennt, mit diesen Faktoren (direkte / indirekte Belastung). */
    satzaequivalent: { primaer: 1.0, sekundaer: 0.5 },

    /* ---------- Muskelgruppen ----------
     * label:   Anzeigename
     * region:  beine | druck | zug | schulter | arme | core (für Tagesprofil und Reihenfolge)
     * groesse: 0 = große Muskelgruppe … 3 = kleine (große kommen in der Reihenfolge zuerst)
     * Wochenziele (in Satzäquivalenten pro Woche, direkte + indirekte Belastung):
     * min/max:     Zielbereich; darunter Unterversorgung, darüber Überversorgung
     * direktMin:   Wochensätze, die direkt (primär) trainiert werden sollten (0 = egal)
     * gewicht:     Bedeutung der Muskelgruppe in der Volumenbewertung
     * frequenzMin: an wie vielen Tagen die Gruppe einen spürbaren Reiz bekommen soll
     * tagesMax:    Satzäquivalente pro Einheit, ab denen die lokale Belastung zu hoch wird */
    muskeln: {
      brust:             { label: 'Brust (mittel/unten)', region: 'druck',    groesse: 1, min: 10,  max: 20, direktMin: 6, gewicht: 1.0, frequenzMin: 2, tagesMax: 9 },
      brust_oben:        { label: 'Obere Brust',          region: 'druck',    groesse: 2, min: 3,  max: 12, direktMin: 3, gewicht: 0.6, frequenzMin: 1, tagesMax: 8 },
      schulter_vorn:     { label: 'Vordere Schulter',     region: 'schulter', groesse: 2, min: 3,  max: 11, direktMin: 0, gewicht: 0.6, frequenzMin: 2, tagesMax: 6 },
      schulter_seitlich: { label: 'Seitliche Schulter',   region: 'schulter', groesse: 2, min: 8,  max: 20, direktMin: 6, gewicht: 1.0, frequenzMin: 3, tagesMax: 7 },
      schulter_hinten:   { label: 'Hintere Schulter',     region: 'schulter', groesse: 2, min: 6,  max: 16, direktMin: 3, gewicht: 0.8, frequenzMin: 2, tagesMax: 7 },
      lat:               { label: 'Latissimus',           region: 'zug',      groesse: 1, min: 10,  max: 20, direktMin: 6, gewicht: 1.0, frequenzMin: 2, tagesMax: 9 },
      ruecken_oben:      { label: 'Oberer Rücken',        region: 'zug',      groesse: 1, min: 10,  max: 22, direktMin: 6, gewicht: 1.0, frequenzMin: 2, tagesMax: 10 },
      trapez:            { label: 'Nacken/Trapez',        region: 'zug',      groesse: 3, min: 0,  max: 12, direktMin: 0, gewicht: 0.2, frequenzMin: 0, tagesMax: 6 },
      unterer_ruecken:   { label: 'Unterer Rücken',       region: 'zug',      groesse: 2, min: 0,  max: 8,  direktMin: 0, gewicht: 0.6, frequenzMin: 0, tagesMax: 4 },
      bizeps:            { label: 'Bizeps',               region: 'arme',     groesse: 3, min: 10,  max: 22, direktMin: 6, gewicht: 0.8, frequenzMin: 2, tagesMax: 8 },
      trizeps:           { label: 'Trizeps',              region: 'arme',     groesse: 3, min: 10,  max: 22, direktMin: 6, gewicht: 0.8, frequenzMin: 2, tagesMax: 8 },
      quadrizeps:        { label: 'Quadrizeps',           region: 'beine',    groesse: 0, min: 8,  max: 20, direktMin: 6, gewicht: 1.0, frequenzMin: 2, tagesMax: 9 },
      beinbeuger:        { label: 'Beinbeuger',           region: 'beine',    groesse: 0, min: 4,  max: 14, direktMin: 3, gewicht: 0.7, frequenzMin: 1, tagesMax: 8 },
      gesaess:           { label: 'Gesäß',                region: 'beine',    groesse: 0, min: 6,  max: 20, direktMin: 0, gewicht: 0.7, frequenzMin: 2, tagesMax: 9 },
      waden:             { label: 'Waden',                region: 'beine',    groesse: 3, min: 0,  max: 14, direktMin: 0, gewicht: 0.2, frequenzMin: 0, tagesMax: 8 },
      core:              { label: 'Core',                 region: 'core',     groesse: 3, min: 6,  max: 14, direktMin: 6, gewicht: 0.7, frequenzMin: 2, tagesMax: 6 },
    },

    /* Synergistisch arbeitende Muskelgruppen: ihre Belastung überschneidet sich (z. B. drücken Brust, vordere
     * Schulter und Trizeps gemeinsam). tagesMax: Satzäquivalente der Gruppe pro Einheit, ab denen die
     * Überschneidung zu viel wird. */
    synergien: {
      druck: { label: 'Drücken (Brust, vordere Schulter, Trizeps)', muskeln: ['brust', 'brust_oben', 'schulter_vorn', 'trizeps'], tagesMax: 18 },
      zug: { label: 'Ziehen (Rücken, hintere Schulter, Bizeps)', muskeln: ['lat', 'ruecken_oben', 'schulter_hinten', 'bizeps'], tagesMax: 26 },
      huefte: { label: 'Hüftstrecker (Gesäß, Beinbeuger, unterer Rücken)', muskeln: ['gesaess', 'beinbeuger', 'unterer_ruecken'], tagesMax: 12 },
    },
    /* Gegenspieler im Wochenvolumen: Verhältnis a : b soll zwischen min und max liegen */
    balance: {
      druck_zug: { label: 'Drücken zu Ziehen', a: 'druck', b: 'zug', min: 0.5, max: 1.2 },
    },

    /* Auffangnetz für Übungen ohne eigene Muskeldaten (z. B. selbst angelegte Übungen):
     * Muskeln werden aus der Gruppe der Übung abgeleitet. */
    gruppenStandard: {
      'Brust': { primaer: ['brust'], sekundaer: ['schulter_vorn', 'trizeps'] },
      'Brust/Trizeps': { primaer: ['brust', 'trizeps'], sekundaer: ['schulter_vorn'] },
      'Rücken': { primaer: ['lat', 'ruecken_oben'], sekundaer: ['bizeps'] },
      'Schulter': { primaer: ['schulter_seitlich'], sekundaer: [] },
      'hintere Schulter': { primaer: ['schulter_hinten'], sekundaer: ['ruecken_oben'] },
      'Nacken': { primaer: ['trapez'], sekundaer: [] },
      'Trizeps': { primaer: ['trizeps'], sekundaer: [] },
      'Bizeps': { primaer: ['bizeps'], sekundaer: [] },
      'Beine': { primaer: ['quadrizeps', 'gesaess'], sekundaer: ['beinbeuger'] },
      'Core': { primaer: ['core'], sekundaer: [] },
    },

    /* Bewegungstypen (Trainingsfunktion) – dienen dem Vergleich beim Tauschen und dem Erkennen von Wiederholungen */
    bewegungen: {
      druecken_horizontal: 'Horizontal drücken', druecken_schraeg: 'Schräg drücken', druecken_vertikal: 'Vertikal drücken',
      dip: 'Dips', fliegende: 'Fliegende',
      ziehen_vertikal: 'Vertikal ziehen', ziehen_horizontal: 'Horizontal rudern',
      abduktion: 'Seitheben', abduktion_horizontal: 'Hintere Schulter', schulterzucken: 'Schulterzucken',
      ellenbogen_strecken: 'Ellenbogen strecken', ellenbogen_beugen: 'Ellenbogen beugen',
      kniebeuge: 'Kniebeuge / Presse', huefte_strecken: 'Hüftstrecker', knie_strecken: 'Knie strecken', waden_heben: 'Waden',
      rumpf_beugen: 'Rumpf beugen', rumpf_halten: 'Rumpf halten',
    },

    /* Geräte: Wechsel- und Aufbauzeit in Sekunden pro Übung (Gewicht einstellen, Hanteln holen, Scheiben laden) */
    geraete: {
      langhantel: { label: 'Langhantel', wechselSek: 90 },
      kurzhantel: { label: 'Kurzhantel', wechselSek: 60 },
      maschine: { label: 'Maschine', wechselSek: 45 },
      kabel: { label: 'Kabelzug', wechselSek: 45 },
      koerpergewicht: { label: 'Körpergewicht', wechselSek: 30 },
      standard: { label: 'Sonstiges', wechselSek: 60 },
    },

    /* Belastung/Anspruch einer Übung: hoch = schwer und/oder technisch anspruchsvoll.
     * ermuedung: Gewicht für die Tagesbelastung; rang: Position in der Übungsreihenfolge (klein = früh) */
    belastung: {
      hoch: { label: 'hoch', ermuedung: 1.5, rang: 0, aufwaermSaetze: 2 },
      mittel: { label: 'mittel', ermuedung: 1.0, rang: 1, aufwaermSaetze: 1 },
      niedrig: { label: 'niedrig', ermuedung: 0.6, rang: 2, aufwaermSaetze: 0 },
    },

    /* ---------- Trainingsdauer (Minuten, inklusive Aufwärmen) ---------- */
    dauer: {
      minMin: 45,          // darunter ist ein Tag zu kurz (Pflichtregel)
      zielMin: 60,         // Wunschbereich
      zielMax: 65,
      maxMin: 75,          // absolute Obergrenze (Pflichtregel)
      tempoSek: 3.2,       // Sekunden pro Wiederholung
      satzSetupSek: 8,     // Einrichten/Einsteigen pro Satz
      arbeitStandard: 40,  // Arbeitszeit pro Satz, wenn keine Wiederholungszahl bekannt ist
      negativSatzSek: 45,  // Arbeitszeit eines Negativsatzes
      allgemeinesAufwaermenSek: 300,  // allgemeines Warm-up zu Beginn der Einheit
      aufwaermsatzSek: 60,            // ein Aufwärmsatz inklusive Pause
      geplantePausenSek: 120,         // Pause, falls die Übung keine angibt
      saetzeMin: { grund: 3, isolation: 2 },  // darunter wird nicht gekürzt (außer die Übung hat selbst weniger)
    },

    /* ---------- Qualitätsbewertung (0–100) ----------
     * Gewichte der Teilbewertungen (Summe 1). Die Abwechslung wirkt nur als Faktor
     * zwischen (1 − abwechslungGewicht) und 1: Sie kann eine schlechte Struktur nie ausgleichen. */
    qualitaet: {
      gewichte: {
        volumen: 0.26,        // Wochenvolumen je Muskelgruppe liegt im Zielbereich (direkt + indirekt)
        haeufigkeit: 0.14,    // Trainingshäufigkeit und Verteilung über die Tage
        regeneration: 0.14,   // lokale Überlastung, Synergien, Häufung schwerer Übungen, gleichmäßige Tagesbelastung
        reihenfolge: 0.06,    // sinnvolle Übungsreihenfolge
        dauer: 0.12,          // Tagesdauer nahe am Zielbereich
        wuensche: 0.12,       // erfüllte Wunschregeln
        muster: 0.10,         // keine unnötigen Wiederholungen desselben Bewegungsmusters am selben Tag
        balance: 0.06,        // Gleichgewicht zwischen Gegenspielern (Drücken : Ziehen)
      },
      abwechslungGewicht: 0.10,
      abwechslung: { neuMin: 0.3, neuMax: 0.7 },   // Anteil neuer Übungen unter den austauschbaren
      // refGewicht: wie viele „volle“ Muskelgruppen (Gewicht 1) fehlen dürfen, bis die Teilnote 0 ist;
      // kleiner = strenger. Verhindert, dass eine einzelne Schwäche im Mittelwert untergeht.
      volumen: { anteilGesamt: 0.7, anteilDirekt: 0.3, refGewicht: 3 },
      haeufigkeit: { reizSchwelle: 1.0, maxTagesanteil: 0.55, anteilFrequenz: 0.6, refGewicht: 3 },
      regeneration: { maxSchwerProTag: 3, tagesBalance: 0.15 },
      mehrfachWiederholung: 0.5,   // Faktor, wenn eine Übung schon in zwei Plänen hintereinander vorkam
    },

    /* Wunschregeln (Mindestanforderungen, die nur bei Konflikten zurückstehen).
     * gewicht: Bedeutung; bei Konflikten wird die Regel mit dem kleinsten Gewicht zuerst geopfert. */
    wuensche: {
      hinten: { gewicht: 10, text: 'Hintere Schulter ausreichend trainiert (direkt oder über Rudern)' },
      schulterdruecken: { gewicht: 20, text: 'Mindestens 1× Schulterdrücken oder Schultermaschine' },
      core: { gewicht: 40, text: 'Mindestens 2× Core pro Woche' },
    },

    /* ---------- Suche ---------- */
    suche: {
      versuche: 60,          // maximale Anzahl zufälliger Startpläne
      mindestGueltige: 12,   // so viele gültige Kandidaten wenigstens bewerten, bevor die Suche abbricht
      stagnation: 18,        // Abbruch, wenn so viele neue Kandidaten keine Verbesserung brachten
      topK: 3,               // so viele beste Kandidaten werden noch lokal verbessert
      verbesserungsRunden: 2,
      gleichwertig: 0.15,    // Qualitätspunkte, innerhalb derer Kandidaten als gleichwertig gelten (dann entscheidet der Zufall)
      bedarfGewicht: 3,      // wie stark fehlendes Volumen die Auswahl einer Übung beeinflusst
      kontinuitaet: 1.3,     // Auswahlgewicht für Übungen aus dem vorherigen Plan
      zusatzMinGewinn: 0.8,  // Qualitätspunkte, die eine Zusatzübung mindestens bringen muss
      maxZusatzProTag: 2,    // so viele Zusatzübungen zusätzlich zum Arme-/Ergänzungsplatz je Tag
      maxZusatz: 4,          // so viele Zusatzübungen höchstens je Startplan
      fokusBonus: 1.5,       // Auswahlgewicht für Übungen, die zum Tagesschwerpunkt passen
    },

    /* ---------- Tauschen ---------- */
    tausch: {
      maxSchritte: 4,           // so viele andere Übungen darf die Anpassung höchstens verändern
      qualitaetsToleranz: 3,    // Qualitätsverlust (Punkte), der ohne weitere Änderung akzeptiert wird
      minGewinn: 1.5,           // eine weitere Änderung muss mindestens so viele Punkte bringen
      aehnlichkeit: { bewegung: 0.35, primaer: 0.25, sekundaer: 0.1, geraet: 0.1, typ: 0.1, belastung: 0.1 },
    },
  };

  /** Tiefe Kopie von CONFIG, in die `over` (gleiche Struktur) eingemischt wird */
  function makeConfig(over) {
    const merge = (a, b) => {
      const out = Array.isArray(a) ? a.slice() : { ...a };
      for (const k of Object.keys(b || {})) {
        const v = b[k];
        out[k] = v && typeof v === 'object' && !Array.isArray(v) && a && typeof a[k] === 'object' && !Array.isArray(a[k]) ? merge(a[k], v) : v;
      }
      return out;
    };
    return merge(CONFIG, over || {});
  }

  const api = { CONFIG, makeConfig };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TrainingConfig = api;
})(typeof self !== 'undefined' ? self : this);
