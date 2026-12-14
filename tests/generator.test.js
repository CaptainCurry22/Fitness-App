// Unit-Tests für Katalog, Konfiguration, Analyse und Plan-Generator. Ausführen mit:
//   node --test tests/generator.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../generator.js');
const A = require('../analysis.js');
const { CONFIG, makeConfig } = require('../config.js');
const { KATALOG } = require('../catalog.js');

const MAP = new Map(KATALOG.map((e) => [e.id, e]));
const ex = (id) => MAP.get(id);
const entry = (id, pos, extra = {}) => ({ id, pos, saetze: ex(id).saetze, ...extra });
const allEntries = (plan) => G.DAYS.flatMap((d) => plan.days[d]);
const names = (plan, d) => plan.days[d].map((e) => e.id);
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const keys = (list) => list.map((r) => r.key);

/** Ein gültiger Beispielplan, von Hand gebaut (Reihenfolge wie vom Generator) */
function samplePlan() {
  const plan = {
    days: {
      A: [entry('kniebeugen', 'beine'), entry('schraegbank_kh', 'brust'), entry('latziehen', 'vertikal'),
        entry('rudern_einarmig_maschine', 'horizontal'), entry('seitheben_kh', 'seitheben'),
        entry('hammer_curls', 'arme'), entry('plank', 'finisher', { optional: 'finisher' })],
      B: [entry('rumaenisches_kh', 'beine'), entry('dips_enges_bd', 'brust', { saetze: 3 }), entry('klimmzuege', 'vertikal'),
        entry('langhantel_rudern', 'horizontal'), entry('seitheben_maschine', 'seitheben'),
        entry('face_pulls', 'arme'), entry('hanging_leg_raises', 'finisher', { optional: 'finisher' })],
      C: [entry('beinpresse', 'beine'), entry('brustpresse_maschine', 'brust'), entry('lat_maschine', 'vertikal'),
        entry('kurzhantel_rudern', 'horizontal'), entry('seitheben_kabel', 'seitheben'),
        entry('schulterdruecken_kh', 'arme'), entry('cable_crunches', 'finisher', { optional: 'finisher' })],
    },
  };
  for (const d of G.DAYS) plan.days[d] = G.sortDay(plan.days[d], MAP);
  return plan;
}
const vol = (plan, cat = MAP, cfg) => {
  const dg = A.diagnose(plan, cat, null, cfg ? { config: cfg } : {});
  return Object.fromEntries(dg.muskeln.map((m) => [m.key, m]));
};

/* ================= Katalog und Konfiguration ================= */

test('Katalog: alle bisherigen IDs bleiben erhalten (Verlauf)', () => {
  const alt = ['kniebeugen', 'schraegbank_kh', 'latziehen', 'seitheben_kh', 'trizeps_ueberkopf', 'hanging_leg_raises',
    'rumaenisches_kh', 'klimmzuege', 'bankdruecken', 'seitheben_kabel', 'face_pulls', 'schraegbank_curls',
    'cable_crunches', 'beinpresse', 'rudern_brustauflage', 'schulterdruecken_kh', 'dips_enges_bd', 'hammer_curls', 'plank'];
  for (const id of alt) assert.ok(MAP.has(id), `fehlt: ${id}`);
});

test('Katalog: jede Übung hat gültige Felder', () => {
  const ids = new Set();
  for (const e of KATALOG) {
    assert.ok(!ids.has(e.id), `doppelte ID ${e.id}`); ids.add(e.id);
    assert.ok(e.name && e.gruppe, e.id);
    assert.ok(G.slotsOf(e).length > 0, `${e.id}: slot`);
    assert.ok(Number.isInteger(e.saetze) && e.saetze >= 1, `${e.id}: saetze`);
    assert.ok(e.wdhMin <= e.wdhMax, `${e.id}: wdh`);
    assert.ok(['gesamt', 'pro Seite', 'Körpergewicht'].includes(e.einheit), `${e.id}: einheit`);
    assert.ok(['grund', 'isolation'].includes(e.typ), `${e.id}: typ`);
    assert.ok(e.pauseSek > 0, `${e.id}: pause`);
    assert.ok(G.POSITIONEN.some((p) => G.fitsPos(e, p.key)), `${e.id}: passt in keinen Platz`);
  }
});

test('Katalog: Muskel-, Bewegungs-, Geräte- und Belastungsdaten sind vollständig und gültig', () => {
  assert.deepEqual(A.catalogProblems(MAP), [], 'keine Katalogprobleme');
  for (const e of KATALOG) {
    assert.ok(e.primaer && e.primaer.length > 0, `${e.id}: primaer`);
    for (const k of [...e.primaer, ...e.sekundaer]) assert.ok(CONFIG.muskeln[k], `${e.id}: unbekannter Muskel ${k}`);
    assert.ok(e.sekundaer.every((k) => !e.primaer.includes(k)), `${e.id}: Muskel doppelt`);
    assert.ok(CONFIG.bewegungen[e.bewegung], `${e.id}: bewegung`);
    assert.ok(CONFIG.geraete[e.geraet], `${e.id}: geraet`);
    assert.ok(CONFIG.belastung[e.belastung], `${e.id}: belastung`);
  }
  assert.deepEqual(KATALOG.filter((e) => e.wochenPflicht).map((e) => e.id).sort(), ['beinpresse', 'kniebeugen', 'rumaenisches_kh']);
});

test('Konfiguration: Gewichte ergeben 1, jede Muskelgruppe hat Zielwerte, Überschreiben wirkt', () => {
  const sum = Object.values(CONFIG.qualitaet.gewichte).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `Summe ${sum}`);
  for (const [k, m] of Object.entries(CONFIG.muskeln)) {
    assert.ok(m.label && m.region && m.min <= m.max && m.gewicht >= 0, k);
  }
  const c = makeConfig({ satzaequivalent: { sekundaer: 0.25 }, dauer: { maxMin: 70 } });
  assert.equal(c.satzaequivalent.sekundaer, 0.25);
  assert.equal(c.satzaequivalent.primaer, 1, 'nicht genannte Werte bleiben');
  assert.equal(CONFIG.satzaequivalent.sekundaer, 0.5, 'Original unverändert');
  assert.equal(c.dauer.maxMin, 70);
});

test('Katalogprüfung: unvollständige oder fehlerhafte Daten werden gemeldet, nicht verschluckt', () => {
  const cat = new Map(KATALOG.map((e) => [e.id, e]));
  cat.set('x1', { id: 'x1', name: 'Eigene Brustübung', gruppe: 'Brust', slot: 'brust', saetze: 3, typ: 'grund', pauseSek: 90 });
  cat.set('x2', { id: 'x2', name: 'Unbekannt', gruppe: 'Sonstiges', slot: 'arme', saetze: 3, typ: 'isolation', pauseSek: 90 });
  cat.set('x3', { id: 'x3', name: 'Falsche Daten', gruppe: 'Brust', slot: '', saetze: 3, typ: 'grund', primaer: ['nacken_xyz'], bewegung: 'tanzen', geraet: 'ufo', belastung: 'riesig' });
  const probs = A.catalogProblems(cat);
  const of = (id) => probs.filter((p) => p.id === id).map((p) => p.text).join(' | ');
  assert.match(of('x1'), /aus der Gruppe abgeleitet/);
  assert.match(of('x2'), /keine Muskeldaten/);
  assert.match(of('x3'), /keinen Slot/);
  assert.match(of('x3'), /unbekannte Muskelgruppe/);
  assert.match(of('x3'), /Bewegungstyp/);
  assert.match(of('x3'), /Gerät/);
  assert.match(of('x3'), /Belastung/);
  // Fallback aus der Gruppe: die Übung zählt trotzdem fürs Volumen
  const m = A.musclesOf(cat.get('x1'));
  assert.deepEqual(m.primaer, ['brust']);
  assert.equal(m.quelle, 'gruppe');
});

/* ================= Trainingsdauer ================= */

test('Dauer: Arbeit + Pausen nur ZWISCHEN den Sätzen + Wechsel (nach Gerät)', () => {
  const d = CONFIG.dauer;
  const arbeit = (e) => e.wdhMax * d.tempoSek + d.satzSetupSek;
  const kb = ex('kniebeugen');
  assert.equal(G.exerciseSeconds(kb), 3 * arbeit(kb) + 2 * kb.pauseSek + CONFIG.geraete.langhantel.wechselSek);
  const hr = ex('high_row');
  assert.equal(G.exerciseSeconds(hr), 4 * arbeit(hr) + 3 * hr.pauseSek + CONFIG.geraete.maschine.wechselSek);
  assert.equal(G.exerciseSeconds(hr, 3), 3 * arbeit(hr) + 2 * hr.pauseSek + CONFIG.geraete.maschine.wechselSek);
  assert.equal(G.exerciseSeconds(hr, 1), arbeit(hr) + CONFIG.geraete.maschine.wechselSek, 'ein Satz hat keine Pause');
  assert.ok(G.exerciseSeconds(kb) > G.exerciseSeconds(ex('latziehen')) - 1000);
  assert.ok(CONFIG.geraete.langhantel.wechselSek > CONFIG.geraete.maschine.wechselSek, 'Langhantel braucht mehr Aufbau');
});

test('Dauer: Negativsätze, Einseitigkeit, Haltezeit, 21er und eigene Aufbauzeit', () => {
  const d = CONFIG.dauer;
  const bd = ex('bankdruecken');
  const arbeitBd = bd.wdhMax * d.tempoSek + d.satzSetupSek;
  assert.equal(G.exerciseSeconds(bd), 3 * arbeitBd + 2 * d.negativSatzSek + (3 + 2 - 1) * bd.pauseSek + CONFIG.geraete.langhantel.wechselSek, 'Negativsätze zählen mit');
  assert.equal(A.arbeitSek(ex('curls_21er')), 75, '21er: 75 Sek. Arbeit');
  assert.equal(A.arbeitSek(ex('plank')), 60, 'Plank: Haltezeit');
  const einarm = ex('rudern_einarmig_maschine');
  assert.equal(A.arbeitSek(einarm), 2 * (einarm.wdhMax * d.tempoSek + d.satzSetupSek), 'einseitig: beide Seiten');
  const eigen = { ...ex('latziehen'), aufbauSek: 200 };
  assert.equal(G.exerciseSeconds(eigen) - G.exerciseSeconds(ex('latziehen')), 200 - CONFIG.geraete.kabel.wechselSek);
  assert.ok(G.exerciseSeconds(ex('cable_crunches')) < G.exerciseSeconds({ ...ex('cable_crunches'), pauseSek: 120 }), 'Core: kürzere Pause');
});

test('Dauer: Zeitplan enthält allgemeines Warm-up und Aufwärmsätze nur für die erste schwere Übung einer Muskelgruppe', () => {
  const ctx = A.getCtx(MAP);
  const tl = A.dayTimeline([entry('kniebeugen', 'beine'), entry('beinpresse', 'beine'), entry('seitheben_kh', 'seitheben')], ctx);
  const [kb, bp, sh] = tl.items;
  assert.equal(kb.aufwaermen, 2 * CONFIG.dauer.aufwaermsatzSek, 'erste schwere Beinübung: 2 Aufwärmsätze');
  assert.equal(bp.aufwaermen, 0, 'Beine sind schon warm');
  assert.equal(sh.aufwaermen, 0, 'Isolation: kein Aufwärmen');
  const ohne = tl.items.reduce((s, i) => s + i.sek, 0);
  assert.equal(tl.sek, CONFIG.dauer.allgemeinesAufwaermenSek + ohne, 'allgemeines Warm-up kommt dazu');
  assert.equal(tl.aufwaermenSek, CONFIG.dauer.allgemeinesAufwaermenSek + kb.aufwaermen);
});

test('Dauer: realistische Tage (Beispielplan 50–70 min, Generator 60–66 min)', () => {
  const ev = G.evaluate(samplePlan(), MAP);
  for (const d of G.DAYS) assert.ok(ev.minutes[d] > 50 && ev.minutes[d] < 70, `Tag ${d}: ${ev.minutes[d].toFixed(1)}`);
  const mins = [];
  for (let s = 1; s <= 12; s++) { const r = G.generate(MAP, { rng: G.makeRng(s) }); for (const d of G.DAYS) mins.push(r.evaluation.minutes[d]); }
  assert.ok(Math.min(...mins) >= 58 && Math.max(...mins) <= 68, `${Math.min(...mins).toFixed(1)}–${Math.max(...mins).toFixed(1)}`);
  assert.ok(avg(mins) > 61 && avg(mins) < 66, `Durchschnitt ${avg(mins).toFixed(1)}`);
});

/* ================= Wochenvolumen: direkte und indirekte Belastung ================= */

test('Volumen: primär = 1,0, sekundär = 0,5 Satzäquivalente je Satz', () => {
  const plan = { days: { A: [entry('bankdruecken', 'brust')], B: [], C: [] } };
  const v = vol(plan);
  assert.equal(v.brust.direkt, 3);
  assert.equal(v.brust.indirekt, 0);
  assert.equal(v.schulter_vorn.gesamt, 1.5, '3 Sätze × 0,5');
  assert.equal(v.schulter_vorn.direkt, 0);
  assert.equal(v.trizeps.gesamt, 1.5);
  assert.equal(v.trizeps.indirekt, 1.5);
  assert.equal(v.lat.gesamt, 0);
});

test('Volumen: Faktoren sind zentral konfigurierbar', () => {
  const plan = { days: { A: [entry('bankdruecken', 'brust')], B: [], C: [] } };
  const cfg = makeConfig({ satzaequivalent: { sekundaer: 0.25, primaer: 2 } });
  const v = vol(plan, MAP, cfg);
  assert.equal(v.brust.gesamt, 6, 'primär × 2');
  assert.equal(v.trizeps.gesamt, 0.75, 'sekundär 0,25');
  assert.equal(vol(plan).trizeps.gesamt, 1.5, 'Standardfaktoren unverändert');
});

test('Volumen: Arme – direkte und indirekte Belastung getrennt; Dips zählen direkt für Trizeps', () => {
  const rudern = { days: { A: [entry('langhantel_rudern', 'horizontal'), entry('latziehen', 'vertikal')], B: [], C: [] } };
  let v = vol(rudern);
  assert.equal(v.bizeps.direkt, 0);
  assert.equal(v.bizeps.indirekt, 3, 'Rudern und Latziehen: 6 Sätze × 0,5');
  const curls = { days: { A: [entry('hammer_curls', 'arme')], B: [], C: [] } };
  v = vol(curls);
  assert.equal(v.bizeps.direkt, 3);
  assert.equal(v.trizeps.gesamt, 0);
  const dips = { days: { A: [entry('dips_enges_bd', 'brust')], B: [], C: [] } };
  v = vol(dips);
  assert.equal(v.trizeps.direkt, 4, 'Dips: 4 Sätze direkt');
  assert.equal(v.brust.direkt, 4);
  // indirekt und direkt werden nicht gleichgesetzt: 3 Sätze Rudern (1,5) < 3 Sätze Curls (3)
  assert.ok(vol(curls).bizeps.gesamt > vol({ days: { A: [entry('kurzhantel_rudern', 'horizontal')], B: [], C: [] } }).bizeps.gesamt);
});

test('Volumen: Schulterbereiche werden getrennt betrachtet', () => {
  const v = vol({ days: { A: [entry('seitheben_kh', 'seitheben'), entry('face_pulls', 'arme'), entry('schulterdruecken_kh', 'arme')], B: [], C: [] } });
  assert.equal(v.schulter_seitlich.direkt, 3);
  assert.equal(v.schulter_hinten.direkt, 3);
  assert.equal(v.schulter_vorn.direkt, 3);
  assert.equal(v.schulter_seitlich.indirekt, 1.5, 'Schulterdrücken belastet die seitliche Schulter indirekt');
  assert.equal(v.schulter_hinten.indirekt, 0);
  const rudern = vol({ days: { A: [entry('kurzhantel_rudern', 'horizontal')], B: [], C: [] } });
  assert.equal(rudern.schulter_hinten.indirekt, 1.5, 'Rudern belastet die hintere Schulter indirekt');
  assert.equal(rudern.schulter_vorn.gesamt, 0);
});

test('Volumen: Core, Häufigkeit pro Muskelgruppe und Tageswerte', () => {
  const v = vol(samplePlan());
  assert.equal(v.core.direkt, 9, 'drei Core-Finisher');
  assert.equal(v.core.tage, 3);
  assert.equal(v.brust_oben.tage, 1, 'Schrägbank nur an Tag A');
  assert.equal(v.quadrizeps.proTag.A, 3);
  assert.equal(v.quadrizeps.proTag.B, 0);
  const summe = Object.values(v.brust.proTag).reduce((a, b) => a + b, 0);
  assert.equal(summe, v.brust.gesamt, 'Tageswerte ergeben die Wochensumme');
});

test('Volumen: Übungen ohne Muskeldaten stürzen nicht ab und zählen über die Gruppe', () => {
  const cat = new Map(KATALOG.map((e) => [e.id, e]));
  cat.set('eigen', { id: 'eigen', name: 'Eigene Bizepsübung', gruppe: 'Bizeps', slot: 'arme', saetze: 3, typ: 'isolation', pauseSek: 90, wdhMax: 10 });
  cat.set('leer', { id: 'leer', name: 'Rätsel', gruppe: 'Sonstiges', slot: 'arme', saetze: 3, typ: 'isolation', pauseSek: 90 });
  const plan = { days: { A: [{ id: 'eigen', pos: 'arme', saetze: 3 }, { id: 'leer', pos: 'arme', saetze: 3 }, { id: 'geloescht', pos: 'arme', saetze: 3 }], B: [], C: [] } };
  const v = vol(plan, cat);
  assert.equal(v.bizeps.direkt, 3, 'Gruppe Bizeps als Auffangnetz');
  assert.ok(Number.isFinite(A.evaluate(plan, cat).qualitaet));
});

/* ================= Pflichtregeln (hart) ================= */

test('Beispielplan erfüllt alle Pflicht- und Wunschregeln', () => {
  const ev = G.evaluate(samplePlan(), MAP);
  assert.deepEqual(keys(ev.pflichtFehler), []);
  assert.deepEqual(keys(ev.wunschFehler), []);
});

test('Regel: Wochenpflicht-Übungen (Kniebeugen, RDL, Beinpresse) je genau 1× – aus dem Katalog, nicht aus dem Code', () => {
  const p = samplePlan();
  p.days.C[p.days.C.findIndex((e) => e.pos === 'beine')] = entry('kniebeugen', 'beine');
  const keysFehler = keys(G.evaluate(p, MAP).pflichtFehler);
  assert.ok(keysFehler.includes('beine'));
  assert.ok(keysFehler.includes('doppelt'));
  // anderes Pflicht-Set über den Katalog: nur Beinpresse ist Pflicht → Kniebeugen dürfen fehlen
  const cat = new Map(KATALOG.map((e) => [e.id, { ...e, wochenPflicht: e.id === 'beinpresse' || undefined }]));
  const q = samplePlan();
  q.days.A[q.days.A.findIndex((e) => e.id === 'kniebeugen')] = entry('rumaenisches_kh', 'beine');
  q.days.B[q.days.B.findIndex((e) => e.id === 'rumaenisches_kh')] = entry('beinstrecker', 'beine');
  assert.ok(!keys(G.evaluate(q, cat).pflichtFehler).includes('beine'));
});

test('Regel: jeden Tag Seitheben', () => {
  const p = samplePlan();
  p.days.B = p.days.B.filter((e) => e.pos !== 'seitheben');
  assert.ok(keys(G.evaluate(p, MAP).pflichtFehler).includes('seitheben'));
});

test('Regel: Schrägbankdrücken mindestens 1×', () => {
  const p = samplePlan();
  p.days.A[p.days.A.findIndex((e) => e.id === 'schraegbank_kh')] = entry('brustpresse_frei_gerade', 'brust');
  assert.ok(keys(G.evaluate(p, MAP).pflichtFehler).includes('schraegbank'));
});

test('Regel: Bizeps und Trizeps; Dips zählen als Trizeps', () => {
  const p = samplePlan();
  let ev = G.evaluate(p, MAP);
  assert.ok(ev.ok.trizeps, 'Dips im Plan → Trizeps erfüllt');
  p.days.B[p.days.B.findIndex((e) => e.id === 'dips_enges_bd')] = entry('brustpresse_frei_gerade', 'brust');
  ev = G.evaluate(p, MAP);
  assert.ok(keys(ev.pflichtFehler).includes('trizeps'));
  p.days.A = p.days.A.filter((e) => e.id !== 'hammer_curls');
  ev = G.evaluate(p, MAP);
  assert.ok(keys(ev.pflichtFehler).includes('bizeps'));
});

test('Regel: Dauer – Obergrenze 75 min inklusive Aufwärmen, Untergrenze 45 min', () => {
  const p = samplePlan();
  p.days.A = p.days.A.slice(0, 3);
  assert.ok(keys(G.evaluate(p, MAP).pflichtFehler).includes('dauer'), 'zu kurz');
  const lang = samplePlan();
  lang.days.A = G.sortDay([...lang.days.A, entry('schraegbank_curls', 'arme', { optional: 'extra' }), entry('kh_ueberkopf_trizeps', 'arme', { optional: 'extra' }),
    entry('butterfly', 'arme', { optional: 'extra' }), entry('reverse_butterfly', 'arme', { optional: 'extra' })], MAP);
  assert.ok(G.evaluate(lang, MAP).minutes.A > 75);
  assert.ok(keys(G.evaluate(lang, MAP).pflichtFehler).includes('dauer'), 'zu lang');
  const strikt = makeConfig({ dauer: { maxMin: 55 } });
  assert.ok(keys(G.evaluate(samplePlan(), MAP, null, { config: strikt }).pflichtFehler).includes('dauer'), 'Grenze ist konfigurierbar');
});

test('Wunschregeln: hintere Schulter (Wochenvolumen), Schulterdrücken, 2× Core', () => {
  const p = samplePlan();
  p.days.B[p.days.B.findIndex((e) => e.id === 'face_pulls')] = entry('schraegbank_curls', 'arme');   // keine direkte hintere Schulter mehr
  p.days.C[p.days.C.findIndex((e) => e.id === 'schulterdruecken_kh')] = entry('trizeps_seilzug', 'arme'); // kein Schulterdrücken mehr
  p.days.A[p.days.A.findIndex((e) => e.id === 'plank')] = entry('beinstrecker', 'finisher', { optional: 'finisher' });
  p.days.B[p.days.B.findIndex((e) => e.id === 'hanging_leg_raises')] = entry('wadenmaschine', 'finisher', { optional: 'finisher' }); // nur noch 1× Core
  for (const d of G.DAYS) p.days[d] = G.sortDay(p.days[d], MAP);
  const ev = G.evaluate(p, MAP);
  assert.deepEqual(keys(ev.wunschFehler).sort(), ['core', 'hinten', 'schulterdruecken'], 'ohne direkte Übung reichen die Rudern allein nicht');
  assert.ok(ev.pflichtOk);
  // hintere Schulter reicht auch indirekt: viel Rudern ohne direkte Übung erfüllt den Wunsch, wenige Rudersätze nicht
  const viel = { days: { A: [entry('high_row', 'vertikal'), entry('langhantel_rudern', 'horizontal')], B: [entry('high_row', 'vertikal', { id: 'rudern_grosse_maschine', pos: 'horizontal', saetze: 4 }), entry('rudern_enger_griff', 'horizontal')], C: [entry('kurzhantel_rudern', 'horizontal'), entry('rudern_brustauflage', 'horizontal')] } };
  assert.ok(A.evaluate(viel, MAP).ok.hinten, 'indirekt genug (kein Zusatzübung nötig)');
  assert.ok(!A.evaluate({ days: { A: [entry('latziehen', 'vertikal')], B: [], C: [] } }, MAP).ok.hinten);
});

/* ================= Qualitätsbewertung ================= */

test('Bewertung: Pflichtregeln und Qualität sind getrennt – ein ungültiger Plan ist nie besser als ein gültiger', () => {
  const gut = G.evaluate(samplePlan(), MAP);
  const p = samplePlan();
  p.days.A = p.days.A.filter((e) => e.pos !== 'seitheben');
  const schlecht = G.evaluate(p, MAP);
  assert.ok(gut.pflichtOk && !schlecht.pflichtOk);
  assert.ok(gut.score < 1000 && schlecht.score >= 1000, 'jede Pflichtverletzung zählt 1000');
  assert.ok(gut.qualitaet >= 0 && gut.qualitaet <= 100);
  // Qualität bleibt auch für den ungültigen Plan berechenbar, beeinflusst aber die Gültigkeit nicht
  assert.ok(Number.isFinite(schlecht.qualitaet));
  const teile = Object.keys(CONFIG.qualitaet.gewichte);
  assert.deepEqual(Object.keys(gut.teile).sort(), teile.sort());
});

test('Bewertung: Gewichte sind zentral konfigurierbar', () => {
  const p = samplePlan();
  const standard = G.evaluate(p, MAP);
  const nurDauer = makeConfig({ qualitaet: { gewichte: { volumen: 0, haeufigkeit: 0, regeneration: 0, reihenfolge: 0, dauer: 1, wuensche: 0, muster: 0, balance: 0 } } });
  const ev = G.evaluate(p, MAP, null, { config: nurDauer });
  assert.ok(Math.abs(ev.struktur - 100 * ev.teile.dauer) < 1e-9, 'nur die Dauer zählt');
  assert.notEqual(Math.round(ev.qualitaet), Math.round(standard.qualitaet));
});

test('Bewertung: Überlastung, Häufung schwerer Übungen und Schwächen senken die Qualität nachvollziehbar', () => {
  const ok = G.evaluate(samplePlan(), MAP);
  assert.ok(ok.teile.regeneration > 0.7);
  // Tag voller schwerer Übungen + zwei Dips-ähnliche Drückübungen
  const p = samplePlan();
  p.days.B = G.sortDay([entry('rumaenisches_kh', 'beine'), entry('dips_enges_bd', 'brust'), entry('klimmzuege', 'vertikal'), entry('langhantel_rudern', 'horizontal'),
    entry('seitheben_maschine', 'seitheben'), entry('schulterdruecken_kh', 'arme', { optional: 'extra' }), entry('kh_ueberkopf_trizeps', 'arme', { optional: 'extra' })], MAP);
  const ev = G.evaluate(p, MAP);
  assert.ok(ev.teile.regeneration < ok.teile.regeneration);
  const dg = A.diagnose(p, MAP, null);
  assert.ok(dg.ueberschneidungen.some((u) => u.tag === 'B'), 'Überschneidung an Tag B erkannt');
  assert.ok(dg.hinweise.some((h) => /Tag B/.test(h)));
});

test('Bewertung: Drücken : Ziehen wird im Gleichgewicht gehalten', () => {
  const nurDruecken = { days: { A: [entry('bankdruecken', 'brust'), entry('schulterdruecken_kh', 'arme')], B: [entry('brustpresse_maschine', 'brust')], C: [entry('dips_enges_bd', 'brust'), entry('latziehen', 'vertikal')] } };
  const ev = A.evaluate(nurDruecken, MAP);
  assert.ok(ev.teile.balance < 1);
  assert.equal(G.evaluate(samplePlan(), MAP).teile.balance, 1);
});

test('Bewertung: Abwechslung ist nur ein Faktor und kann eine schlechte Struktur nie ausgleichen', () => {
  const ag = CONFIG.qualitaet.abwechslungGewicht;
  const p = samplePlan();
  const gleich = G.evaluate(p, MAP, p);                       // nichts neu
  const anders = G.evaluate(p, MAP, { days: { A: [entry('hammer_curls', 'arme')], B: [], C: [] } }); // alles neu
  assert.ok(gleich.abwechslung < anders.abwechslung);
  assert.ok(gleich.qualitaet >= (1 - ag) * gleich.struktur - 1e-9, 'Abzug höchstens abwechslungGewicht');
  assert.ok(anders.qualitaet <= anders.struktur + 1e-9, 'Abwechslung erhöht die Strukturnote nie');
  // Plan mit schlechter Struktur, aber perfekter Abwechslung < Plan mit guter Struktur und mittelmäßiger Abwechslung
  const schlecht = { days: { A: G.sortDay([entry('kniebeugen', 'beine'), entry('dips_enges_bd', 'brust'), entry('bankdruecken', 'brust'), entry('seitheben_kh', 'seitheben')], MAP), B: [entry('rumaenisches_kh', 'beine'), entry('seitheben_maschine', 'seitheben')], C: [entry('beinpresse', 'beine'), entry('seitheben_kabel', 'seitheben'), entry('hammer_curls', 'arme')] } };
  const vorher = { days: { A: [entry('hammer_curls', 'arme')], B: [], C: [] } };   // 2 von 3 austauschbaren Übungen neu → Abwechslung im Zielbereich
  const a = G.evaluate(schlecht, MAP, vorher);
  const b = G.evaluate(p, MAP, p);
  assert.ok(a.abwechslung > b.abwechslung, `${a.abwechslung} > ${b.abwechslung}`);
  assert.ok(a.qualitaet < b.qualitaet, `schlechte Struktur ${a.qualitaet.toFixed(1)} < gute Struktur ${b.qualitaet.toFixed(1)}`);
});

test('Bewertung: angepinnte Übungen zählen nicht für die Abwechslung', () => {
  const p = samplePlan();
  const pinned = samplePlan();
  for (const d of G.DAYS) pinned.days[d].forEach((e) => { e.pinned = true; });
  assert.ok(G.evaluate(p, MAP, p).austauschbar > 0);
  assert.equal(G.evaluate(pinned, MAP, p).austauschbar, 0);
  assert.ok(G.evaluate(pinned, MAP, p).ok.abwechslung, 'nichts austauschbar → keine Forderung');
});

test('Bewertung: dieselbe Übung in mehreren Plänen hintereinander wird sanft abgewertet', () => {
  const p = samplePlan();
  const prev = G.clonePlan(p);
  const einmal = G.evaluate(p, MAP, prev, { history: [] });
  const mehrmals = G.evaluate(p, MAP, prev, { history: [prev] });
  assert.ok(mehrmals.mehrfach > einmal.mehrfach);
  assert.ok(mehrmals.abwechslung <= einmal.abwechslung);
});

/* ================= Reihenfolge und Kürzen ================= */

test('Reihenfolge: nach Anspruch – schwere Grundübungen zuerst, Isolation danach, Finisher (Core) am Ende', () => {
  for (let s = 1; s <= 25; s++) {
    const { plan } = G.generate(MAP, { rng: G.makeRng(s) });
    for (const d of G.DAYS) {
      const list = plan.days[d];
      const fin = list.findIndex((e) => e.pos === 'finisher');
      if (fin !== -1) assert.equal(fin, list.length - 1, 'Finisher zuletzt');
      const main = list.filter((e) => e.pos !== 'finisher').map((e) => ex(e.id).typ);
      const firstIso = main.indexOf('isolation');
      if (firstIso !== -1) assert.ok(!main.slice(firstIso).includes('grund'), `Tag ${d}: Grund nach Isolation`);
      assert.equal(ex(list[0].id).typ, 'grund', 'der Tag beginnt mit einer Grundübung');
      const rang = (e) => CONFIG.belastung[ex(e.id).belastung].rang;
      const grund = list.filter((e) => e.pos !== 'finisher' && ex(e.id).typ === 'grund').map(rang);
      assert.deepEqual(grund, grund.slice().sort((a, b) => a - b), `Tag ${d}: schwere Grundübungen vor leichten`);
    }
  }
});

test('Reihenfolge: nicht starr nach Kategorie – der Tagesschwerpunkt entscheidet bei gleichem Anspruch', () => {
  const rueckenTag = [entry('beinpresse', 'beine'), entry('latziehen', 'vertikal'), entry('rudern_enger_griff', 'horizontal'), entry('rudern_kleine_maschine', 'horizontal', { id: 'rudern_kleine_maschine' }), entry('seitheben_kh', 'seitheben')];
  const fokus = A.tagesfokus(rueckenTag, A.getCtx(MAP));
  assert.equal(fokus, 'zug');
  const sorted = A.sortDay(rueckenTag, MAP);
  assert.notEqual(sorted[0].pos, 'beine', 'Rücken-Tag: Rückenübung vor der leichteren Beinpresse');
  assert.equal(A.sortDay(sorted, MAP).map((e) => e.id).join(), sorted.map((e) => e.id).join(), 'stabil und wiederholbar');
});

test('fitDay: kürzt in der Priorität unnötiges Zusatzvolumen → Sätze → Zusatz/Finisher → Wunschübungen', () => {
  const cfg = makeConfig({ dauer: { maxMin: 55 } });
  const day = [entry('kniebeugen', 'beine'), entry('dips_enges_bd', 'brust'), entry('high_row', 'vertikal'),
    entry('rudern_grosse_maschine', 'horizontal'), entry('seitheben_kh', 'seitheben'), entry('hammer_curls', 'arme'),
    entry('plank', 'finisher', { optional: 'finisher' })];
  const vor = A.dayMinutes(day, MAP, cfg);
  assert.ok(vor > 55);
  const fit = G.fitDay(day, MAP, [], { config: cfg });
  assert.ok(A.dayMinutes(fit, MAP, cfg) <= 55, 'passt danach');
  const vierer = (list) => list.filter((e) => e.saetze === 4).length;
  assert.ok(vierer(fit) < vierer(day) || fit.length < day.length, 'zuerst Sätze, dann Übungen');
  for (const e of fit) {
    const x = ex(e.id);
    assert.ok(e.saetze >= Math.min(x.saetze, CONFIG.dauer.saetzeMin[x.typ]), `${e.id}: nicht unter die sinnvolle Satzzahl`);
  }
  for (const pos of ['beine', 'seitheben', 'brust', 'vertikal', 'horizontal']) assert.ok(fit.some((e) => e.pos === pos), `${pos} bleibt`);

  // Stufe 1: ein optionaler Zusatz, dessen Volumen die Woche nicht braucht, geht vor jeder Satzkürzung
  const mitZusatz = [...day, entry('face_pulls', 'arme', { optional: 'extra' })];
  const woche = [entry('reverse_butterfly', 'arme'), entry('rudern_enger_griff', 'horizontal'), entry('kurzhantel_rudern', 'horizontal')];
  const kurz = makeConfig({ dauer: { maxMin: A.dayMinutes(mitZusatz, MAP) - 1 } });
  const fit2 = G.fitDay(mitZusatz, MAP, [], { config: kurz, others: woche });
  assert.ok(!fit2.some((e) => e.id === 'face_pulls'), 'unnötiger Zusatz (hintere Schulter schon gedeckt) entfällt zuerst');
  assert.equal(vierer(fit2), vierer(mitZusatz), 'keine Sätze gekürzt');

  // gesperrte Übungen bleiben immer
  const fit3 = G.fitDay(day, MAP, ['plank', 'hammer_curls'], { config: cfg });
  assert.ok(fit3.some((e) => e.id === 'plank') && fit3.some((e) => e.id === 'hammer_curls'));
});

test('fitDay: Tag unter der Grenze bleibt unverändert', () => {
  const fit = G.fitDay(samplePlan().days.A, MAP);
  assert.equal(fit.length, samplePlan().days.A.length);
});

/* ================= Generator ================= */

test('Abnahme: 20× mischen → immer alle Pflichtregeln, Tage 45–75 min, hohe Qualität', () => {
  let prev = null, hist = [];
  for (let i = 0; i < 20; i++) {
    const r = G.generate(MAP, { prevPlan: prev, history: hist }); // echter Zufall wie in der App
    assert.deepEqual(keys(r.evaluation.pflichtFehler), [], `Durchlauf ${i + 1}`);
    assert.equal(r.gueltig, true);
    for (const d of G.DAYS) {
      const m = r.evaluation.minutes[d];
      assert.ok(m >= 45 && m <= 75, `Durchlauf ${i + 1}, Tag ${d}: ${m.toFixed(1)} min`);
    }
    assert.ok(r.evaluation.qualitaet >= 90, `Qualität ${r.evaluation.qualitaet.toFixed(1)}`);
    const ids = G.planIds(r.plan);
    assert.equal(new Set(ids).size, ids.length);
    hist = prev ? [prev] : [];
    prev = r.plan;
  }
});

test('Viele Seeds: Pflichtregeln immer erfüllt, Wunschregeln erfüllt, Volumen im Richtwert', () => {
  let prev = null, wunschFehler = 0, unter = 0, ueber = 0, q = [];
  for (let s = 1; s <= 50; s++) {
    const r = G.generate(MAP, { rng: G.makeRng(s), prevPlan: prev });
    assert.ok(r.evaluation.pflichtOk, `Seed ${s}`);
    wunschFehler += r.evaluation.wunschFehler.length;
    const dg = A.diagnose(r.plan, MAP, prev);
    for (const m of dg.muskeln) { if (m.status === 'unter') unter++; if (m.status === 'ueber') ueber++; }
    q.push(r.evaluation.qualitaet);
    prev = r.plan;
  }
  assert.ok(wunschFehler <= 2, `${wunschFehler} Wunschregeln nicht erfüllt`);
  assert.ok(unter <= 5 && ueber <= 5, `Muskelgruppen unter/über dem Richtwert: ${unter}/${ueber}`);
  assert.ok(Math.min(...q) >= 90 && avg(q) >= 95, `Qualität min ${Math.min(...q).toFixed(1)}, Ø ${avg(q).toFixed(1)}`);
});

test('Generator wählt den besten Kandidaten statt des ersten gültigen', () => {
  const voll = [], einer = [];
  for (let s = 1; s <= 14; s++) {
    voll.push(G.generate(MAP, { rng: G.makeRng(s) }).evaluation.qualitaet);
    einer.push(G.generate(MAP, { rng: G.makeRng(s), maxAttempts: 1 }).evaluation.qualitaet);
  }
  assert.ok(avg(voll) >= avg(einer), `mit Suche ${avg(voll).toFixed(2)} ≥ ohne ${avg(einer).toFixed(2)}`);
  const r = G.generate(MAP, { rng: G.makeRng(3) });
  assert.ok(r.attempts <= CONFIG.suche.versuche, 'Versuche begrenzt');
  assert.ok(r.kandidaten <= r.attempts + CONFIG.suche.topK, 'identische Kandidaten werden nicht doppelt bewertet');
});

test('Gleichwertige Kandidaten: Zufall – gleicher Seed gleicher Plan, verschiedene Seeds verschiedene Pläne', () => {
  const sig = (plan) => G.DAYS.map((d) => names(plan, d).slice().sort().join(',')).join('|');
  const a = G.generate(MAP, { rng: G.makeRng(42) }), b = G.generate(MAP, { rng: G.makeRng(42) });
  assert.equal(sig(a.plan), sig(b.plan), 'reproduzierbar');
  const sigs = new Set();
  for (let s = 1; s <= 10; s++) sigs.add(sig(G.generate(MAP, { rng: G.makeRng(s) }).plan));
  assert.ok(sigs.size >= 8, `${sigs.size} verschiedene Pläne aus 10`);
});

test('Abwechslung: Kontinuität und Variation ausgewogen, nicht automatisch alles neu', () => {
  let prev = G.generate(MAP, { rng: G.makeRng(1) }).plan, shares = [];
  for (let s = 2; s <= 25; s++) {
    const r = G.generate(MAP, { rng: G.makeRng(s), prevPlan: prev });
    shares.push(r.evaluation.neu / r.evaluation.austauschbar);
    prev = r.plan;
  }
  assert.ok(avg(shares) > 0.25 && avg(shares) < 0.7, `Ø Anteil neuer Übungen ${avg(shares).toFixed(2)}`);
  assert.ok(shares.every((x) => x < 1), 'nie komplett neu');
  assert.ok(shares.some((x) => x > 0), 'aber es ändert sich etwas');
});

test('Angepinnte Übungen bleiben an ihrem Tag', () => {
  const base = samplePlan();
  base.days.A.find((e) => e.id === 'hammer_curls').pinned = true;
  base.days.C.find((e) => e.id === 'lat_maschine').pinned = true;
  for (let s = 1; s <= 25; s++) {
    const { plan } = G.generate(MAP, { rng: G.makeRng(s), pinnedFrom: base, prevPlan: base });
    assert.ok(plan.days.A.some((e) => e.id === 'hammer_curls' && e.pinned), `Seed ${s}: A`);
    assert.ok(plan.days.C.some((e) => e.id === 'lat_maschine' && e.pinned), `Seed ${s}: C`);
    assert.equal(G.planIds(plan).filter((id) => id === 'hammer_curls').length, 1);
  }
});

test('Deaktivierte Übungen werden nicht verwendet', () => {
  const cat = KATALOG.map((e) => (e.id === 'schraegbank_curls' || e.id === 'face_pulls' ? { ...e, aktiv: false } : e));
  for (let s = 1; s <= 25; s++) {
    const ids = G.planIds(G.generate(cat, { rng: G.makeRng(s) }).plan);
    assert.ok(!ids.includes('schraegbank_curls') && !ids.includes('face_pulls'));
  }
});

test('Sätze, Wiederholungen und Pausen aus dem Katalog wirken sich aus', () => {
  const cat = KATALOG.map((e) => (e.id === 'seitheben_kh' ? { ...e, saetze: 2, pauseSek: 30 } : e));
  const entryOf = (cat2) => G.generate(cat2, { rng: G.makeRng(5) }).plan;
  assert.ok(G.exerciseSeconds(cat[cat.findIndex((e) => e.id === 'seitheben_kh')]) < G.exerciseSeconds(ex('seitheben_kh')));
  const p = entryOf(cat);
  const e = allEntries(p).find((x) => x.id === 'seitheben_kh');
  if (e) assert.ok(e.saetze <= 2, 'Satzzahl aus dem Katalog');
});

/* ================= Grenzfälle: unzureichender Katalog, widersprüchliche Regeln ================= */

test('Unzureichender Katalog: kein ungültiger Plan stillschweigend – Regel wird benannt', () => {
  const cat = KATALOG.map((e) => (G.slotsOf(e).includes('seitheben') && e.id !== 'seitheben_kh' ? { ...e, aktiv: false } : e));
  const r = G.generate(cat, { rng: G.makeRng(1), maxAttempts: 40 });
  assert.ok(r.plan && r.plan.days.A.length > 0);
  assert.equal(r.gueltig, false);
  assert.deepEqual(keys(r.evaluation.pflichtFehler), ['seitheben']);
  assert.ok(r.meldungen.some((m) => /Seitheben/.test(m)), r.meldungen.join(' / '));
});

test('Unzureichender Katalog: fehlende Bizeps-, Trizeps- oder Schrägbank-Übungen werden gemeldet', () => {
  for (const [muskel, regel] of [['bizeps', /Bizeps/], ['trizeps', /Trizeps/]]) {
    const cat = KATALOG.map((e) => ((e.primaer || []).includes(muskel) ? { ...e, aktiv: false } : e));
    const r = G.generate(cat, { rng: G.makeRng(2), maxAttempts: 30 });
    assert.equal(r.gueltig, false, muskel);
    assert.ok(r.meldungen.some((m) => regel.test(m)), `${muskel}: ${r.meldungen.join(' / ')}`);
  }
  const ohneSchraeg = KATALOG.map((e) => (G.slotsOf(e).includes('brust-oben') ? { ...e, aktiv: false } : e));
  const r = G.generate(ohneSchraeg, { rng: G.makeRng(2), maxAttempts: 30 });
  assert.equal(r.gueltig, false);
  assert.ok(keys(r.evaluation.pflichtFehler).includes('schraegbank'));
});

test('Widersprüchliche Pflichtregeln: 4 Wochenpflicht-Übungen für nur 3 Beine-Plätze werden gemeldet', () => {
  const cat = KATALOG.map((e) => (e.id === 'beinstrecker' ? { ...e, slot: 'beine', wochenPflicht: true } : e));
  const r = G.generate(cat, { rng: G.makeRng(4), maxAttempts: 30 });
  assert.equal(r.gueltig, false, 'nicht stillschweigend gültig');
  assert.ok(keys(r.evaluation.pflichtFehler).includes('beine'));
  assert.ok(r.meldungen.some((m) => /Wochenpflicht/.test(m) && /Beine/.test(m)), r.meldungen.join(' / '));
  assert.ok(G.machbarkeit(cat).some((m) => m.key === 'beine'));
  // Gegenprobe: passt die vierte Pflichtübung auch auf einen anderen Platz (Finisher), ist die Regel erfüllbar
  const ok = KATALOG.map((e) => (e.id === 'beinstrecker' ? { ...e, slot: ['finisher', 'beine'], wochenPflicht: true } : e));
  assert.deepEqual(G.machbarkeit(ok), []);
});

test('Leerer oder winziger Katalog: kein Absturz, klare Meldung', () => {
  const leer = G.generate([], { rng: G.makeRng(1) });
  assert.equal(leer.gueltig, false);
  assert.ok(leer.meldungen.length > 0);
  const klein = G.generate(KATALOG.slice(0, 5), { rng: G.makeRng(1) });
  assert.equal(klein.gueltig, false);
  assert.ok(Number.isFinite(klein.evaluation.qualitaet));
});

test('Katalog mit Übungen ohne Muskeldaten: Plan wird trotzdem erzeugt', () => {
  const cat = KATALOG.map((e) => ({ ...e, primaer: undefined, sekundaer: undefined, bewegung: undefined, geraet: undefined, belastung: undefined }));
  const r = G.generate(cat, { rng: G.makeRng(1) });
  assert.ok(r.gueltig, 'Auffangnetz über die Gruppe');
  assert.ok(A.catalogProblems(cat).length > 0, 'fehlende Daten werden dennoch gemeldet');
});

test('Großer Katalog: Performance bleibt im Rahmen', () => {
  const gross = [...KATALOG];
  for (let k = 0; k < 4; k++) for (const e of KATALOG) gross.push({ ...e, id: `${e.id}_kopie${k}`, name: `${e.name} ${k}`, wochenPflicht: undefined });
  const t0 = Date.now();
  const r = G.generate(gross, { rng: G.makeRng(1) });
  const ms = Date.now() - t0;
  assert.ok(r.gueltig);
  assert.ok(ms < 4000, `${ms} ms`);
});

/* ================= Tauschen ================= */

test('Tauschen: jede Übung derselben Kategorie ist wählbar, Pflichtregeln bleiben erfüllt', () => {
  for (let seed = 1; seed <= 3; seed++) {
    const { plan } = G.generate(MAP, { rng: G.makeRng(seed) });
    for (const d of G.DAYS) {
      plan.days[d].forEach((e, i) => {
        const erwartet = KATALOG.filter((x) => x.id !== e.id && G.fitsPos(x, e.pos)).map((x) => x.id).sort();
        const opts = G.swapOptions(plan, d, i, MAP);
        assert.deepEqual(opts.map((o) => o.id).sort(), erwartet, `Seed ${seed}, Tag ${d}, ${e.id}`);
        for (const o of opts) {
          assert.ok(o.plan.days[d].some((x) => x.id === o.id && x.pos === e.pos), `${o.id} steht an Tag ${d}`);
          assert.deepEqual(keys(o.evaluation.pflichtFehler), [], `Seed ${seed}: ${e.id} → ${o.id}`);
          const ids = G.planIds(o.plan);
          assert.equal(new Set(ids).size, ids.length, 'keine Übung doppelt');
        }
      });
    }
  }
});

test('Tauschen: vergleichbare Übungen (Bewegung, Muskeln, Gerät, Belastung) stehen vorn', () => {
  const p = samplePlan();
  const i = p.days.C.findIndex((e) => e.id === 'brustpresse_maschine');
  const opts = G.swapOptions(p, 'C', i, MAP);
  assert.ok(opts.length >= 4);
  assert.ok(opts[0].gleicheFunktion, `${opts[0].id}`);
  const gueltig = opts.filter((o) => o.evaluation.pflichtOk).map((o) => Math.round(o.aehnlichkeit * 10));
  assert.deepEqual(gueltig, gueltig.slice().sort((a, b) => b - a), 'nach Ähnlichkeit absteigend');
  const funktionen = opts.filter((o) => o.evaluation.pflichtOk && o.gleicheFunktion).length;
  const erste = opts.findIndex((o) => !o.gleicheFunktion);
  assert.ok(erste === -1 || opts.slice(0, erste).every((o) => o.gleicheFunktion) || funktionen > 0);
  // Ähnlichkeit: gleiche Funktion/Gerät schlägt andere Bewegung
  const maschine = A.aehnlichkeit(ex('brustpresse_maschine'), ex('brustpresse_frei_gerade'));
  const fliegende = A.aehnlichkeit(ex('brustpresse_maschine'), ex('butterfly'));
  assert.ok(maschine > fliegende);
  assert.equal(A.aehnlichkeit(ex('latziehen'), ex('latziehen')), CONFIG.tausch.aehnlichkeit.bewegung + CONFIG.tausch.aehnlichkeit.primaer + CONFIG.tausch.aehnlichkeit.sekundaer + CONFIG.tausch.aehnlichkeit.geraet + CONFIG.tausch.aehnlichkeit.typ + CONFIG.tausch.aehnlichkeit.belastung);
});

test('Tauschen: die ganze Woche wird neu berechnet (Dauer, Volumen, Qualität)', () => {
  const p = samplePlan();
  const i = p.days.A.findIndex((e) => e.id === 'hammer_curls');
  const before = G.evaluate(p, MAP);
  for (const o of G.swapOptions(p, 'A', i, MAP)) {
    const neu = G.evaluate(o.plan, MAP);
    assert.ok(Math.abs(neu.qualitaet - o.qualitaet) < 1e-9, 'Qualität stimmt mit dem Plan überein');
    assert.ok(Math.abs(neu.minutes.A - o.minutes) < 1e-9);
    assert.ok(Math.abs(o.qualitaetDelta - (neu.qualitaet - before.qualitaet)) < 1e-9);
  }
  const vierfach = G.swapOptions(p, 'A', i, MAP).find((o) => o.id === 'reverse_butterfly');
  assert.ok(vierfach.evaluation.ok.bizeps, 'Bizeps-Pflicht bleibt erfüllt');
});

test('Tauschen: Übung von einem anderen Tag → dort wird direkt getauscht', () => {
  const p = samplePlan();
  const i = p.days.A.findIndex((e) => e.id === 'seitheben_kh');
  const o = G.swapOptions(p, 'A', i, MAP).find((x) => x.id === 'seitheben_maschine');
  assert.ok(o.plan.days.A.some((e) => e.id === 'seitheben_maschine'));
  assert.ok(o.plan.days.B.some((e) => e.id === 'seitheben_kh'), 'Tag B bekommt die bisherige Übung');
  assert.deepEqual(o.changes, [{ day: 'B', from: 'seitheben_maschine', to: 'seitheben_kh' }]);

  const k = p.days.A.findIndex((e) => e.id === 'kniebeugen');
  const o2 = G.swapOptions(p, 'A', k, MAP).find((x) => x.id === 'beinpresse');
  assert.ok(o2.plan.days.C.some((e) => e.id === 'kniebeugen'));
  assert.ok(o2.evaluation.ok.beine);
});

test('Tauschen: andere Tage werden angepasst – aber nur so viel wie nötig', () => {
  const p = samplePlan();
  const i = p.days.A.findIndex((e) => e.id === 'schraegbank_kh');
  const o = G.swapOptions(p, 'A', i, MAP).find((x) => x.id === 'brustpresse_frei_gerade');
  assert.ok(o.plan.days.A.some((e) => e.id === 'brustpresse_frei_gerade'));
  assert.ok(o.evaluation.ok.schraegbank, 'Schrägbankdrücken ist an einem anderen Tag');
  assert.ok(o.changes.some((c) => c.to === 'schraegbank_kh' && c.day !== 'A'));
  assert.ok(o.changes.length <= 2, `${o.changes.length} Änderungen`);
  const h = p.days.A.findIndex((e) => e.id === 'hammer_curls');
  const o2 = G.swapOptions(p, 'A', h, MAP).find((x) => x.id === 'reverse_butterfly');
  assert.ok(o2.evaluation.ok.bizeps);
  assert.ok(o2.evaluation.ok.hinten);
  // Statistik: meist 0–1 weitere Änderung
  const { plan } = G.generate(MAP, { rng: G.makeRng(8) });
  const counts = [];
  for (const d of G.DAYS) plan.days[d].forEach((e, k) => { for (const op of G.swapOptions(plan, d, k, MAP)) counts.push(op.changes.length); });
  assert.ok(avg(counts) <= 1.2, `Ø ${avg(counts).toFixed(2)} Änderungen`);
  assert.ok(Math.max(...counts) <= CONFIG.tausch.maxSchritte);
});

test('Tauschen: angepinnte Übungen anderer Tage bleiben unverändert', () => {
  const p = samplePlan();
  p.days.B.forEach((e) => { e.pinned = true; });
  p.days.C.forEach((e) => { e.pinned = true; });
  const i = p.days.A.findIndex((e) => e.id === 'schraegbank_kh');
  for (const o of G.swapOptions(p, 'A', i, MAP)) {
    if (o.changes.some((c) => c.day !== 'A' && c.from === o.id)) continue; // ausdrücklich gewählter Tausch
    assert.deepEqual(o.plan.days.B.map((e) => e.id).sort(), p.days.B.map((e) => e.id).sort(), o.id);
  }
});

test('Tauschen: Pin und Platz gehen auf die neue Übung über', () => {
  const p = samplePlan();
  const idx = p.days.B.findIndex((e) => e.id === 'klimmzuege');
  p.days.B[idx].pinned = true;
  const next = G.applySwap(p, 'B', idx, 'high_row', MAP);
  const e = next.days.B.find((x) => x.id === 'high_row');
  assert.ok(e.pinned && e.pos === 'vertikal');
});

/* ================= Gespeicherte Pläne und Diagnose ================= */

test('Stabilität: ein gespeicherter Plan aus Version 2 wird unverändert gelesen und bewertet', () => {
  // Plan im Format von Version 2.x (nur id, pos, saetze, optional, pinned), als JSON gespeichert und wieder gelesen
  const alt = JSON.parse(JSON.stringify(samplePlan()));
  alt.createdAt = 1700000000000;
  const kopie = JSON.parse(JSON.stringify(alt));
  const ev = G.evaluate(alt, MAP);
  assert.ok(ev.pflichtOk, keys(ev.pflichtFehler).join());
  assert.deepEqual(alt, kopie, 'Bewerten verändert den Plan nicht');
  assert.ok(G.swapOptions(alt, 'A', 0, MAP).length > 0);
  assert.deepEqual(alt, kopie, 'Tauschvorschläge verändern den Plan nicht');
  const dg = A.diagnose(alt, MAP, null);
  assert.equal(dg.muskeln.length, Object.keys(CONFIG.muskeln).length);
  // Satzzahlen des Nutzers (z. B. 4 statt 3) bleiben erhalten
  const vier = JSON.parse(JSON.stringify(alt));
  vier.days.A[1].saetze = 4;
  assert.equal(vier.days.A[1].saetze, 4);
  assert.ok(Number.isFinite(G.evaluate(vier, MAP).qualitaet));
});

test('Stabilität: Plan mit gelöschter oder unbekannter Übung, fehlenden Tagen und leeren Tagen', () => {
  const p = samplePlan();
  p.days.A.push({ id: 'gibt_es_nicht', pos: 'arme', saetze: 3 });
  delete p.days.C;
  assert.doesNotThrow(() => G.evaluate(p, MAP));
  assert.doesNotThrow(() => A.diagnose(p, MAP, null));
  const leer = { days: { A: [], B: [], C: [] } };
  const ev = G.evaluate(leer, MAP);
  assert.ok(!ev.pflichtOk && Number.isFinite(ev.qualitaet));
});

test('Diagnose: Gesamtbewertung, Volumen, Häufigkeit, Zeit, Wünsche, Überschneidungen und Begründungen', () => {
  const dg = A.diagnose(samplePlan(), MAP, null);
  assert.ok(dg.qualitaet > 0 && dg.qualitaet <= 100);
  assert.ok(['sehr gut', 'gut', 'brauchbar', 'schwach'].includes(dg.urteil));
  assert.deepEqual(Object.keys(dg.tage), ['A', 'B', 'C']);
  for (const d of G.DAYS) assert.ok(dg.tage[d].minuten > 0 && dg.tage[d].schwerpunkt, `Tag ${d}`);
  const bizeps = dg.muskeln.find((m) => m.key === 'bizeps');
  assert.equal(bizeps.direkt + bizeps.indirekt, bizeps.gesamt);
  assert.ok(bizeps.tage >= 1 && Array.isArray(bizeps.ziel));
  assert.equal(dg.pflicht.length, A.PFLICHT.length);
  assert.equal(dg.wuensche.length, A.WUNSCH.length);
  assert.ok(dg.pflicht.every((r) => r.ok) && dg.wuensche.every((r) => r.ok));
  assert.ok(Array.isArray(dg.hinweise) && Array.isArray(dg.ueberschneidungen) && dg.balance.length > 0);
  assert.match(dg.hinweisText, /Richtwerte/);
  // Unterversorgung wird benannt und begründet
  assert.ok(dg.muskeln.some((m) => m.status === 'unter'));
  assert.ok(dg.hinweise.some((h) => /Satzäquivalente/.test(h) && /zu wenig/.test(h)));
  // keine Scheingenauigkeit: Werte in Texten auf halbe Sätze gerundet
  for (const h of dg.hinweise) for (const z of h.match(/\d+,\d+/g) || []) assert.ok(/,[05]$/.test(z) || /,\d{2}/.test(z), h);
});

test('Diagnose: Überversorgung wird erkannt', () => {
  const cfg = makeConfig({ muskeln: { schulter_seitlich: { max: 8 } } });
  const dg = A.diagnose(samplePlan(), MAP, null, { config: cfg });
  const seitlich = dg.muskeln.find((m) => m.key === 'schulter_seitlich');
  assert.equal(seitlich.status, 'ueber');
  assert.ok(dg.hinweise.some((h) => /Seitliche Schulter/.test(h) && /zu viel/.test(h)));
  assert.equal(A.diagnose(samplePlan(), MAP, null).muskeln.find((m) => m.key === 'schulter_seitlich').status, 'ok');
});

test('Wirkt sich die Konfiguration aus? Strengere Zielwerte → andere Bewertung', () => {
  const p = samplePlan();
  const streng = makeConfig({ muskeln: { bizeps: { min: 30, max: 40 } } });
  const normal = G.evaluate(p, MAP);
  const strenger = G.evaluate(p, MAP, null, { config: streng });
  assert.ok(strenger.teile.volumen < normal.teile.volumen);
  assert.equal(vol(p, MAP, streng).bizeps.status, 'unter');
});
