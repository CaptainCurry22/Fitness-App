/*
 * Analyse: alles, was einen Plan MISST und BEWERTET (ohne ihn zu verändern).
 *   - Katalogdaten lesen und prüfen (Muskelgruppen, Bewegung, Gerät, Belastung)
 *   - Trainingsdauer (Arbeit, Pausen zwischen den Sätzen, Wechsel, Aufwärmen)
 *   - Wochenvolumen je Muskelgruppe in Satzäquivalenten (direkt + indirekt)
 *   - Pflichtregeln (hart) und Wunschregeln – technisch getrennt von der Qualitätsbewertung
 *   - Qualitätsbewertung (0–100) mit zentral konfigurierbaren Gewichten (config.js)
 *   - Diagnose mit Begründungen
 * Der Generator (generator.js) nutzt diese Funktionen zum Suchen, Reparieren und Tauschen.
 * Läuft im Browser (window.Analysis) und in Node (require).
 */
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const Cfg = isNode ? require('./config.js') : root.TrainingConfig;
  const CONFIG = Cfg.CONFIG;
  const DAYS = CONFIG.tage;

  /** Aufbau eines Tages: Plätze (Positionen) und welche Katalog-Slots sie aufnehmen.
   *  variabel: Übungen auf diesen Plätzen zählen für die Abwechslung */
  const POSITIONEN = [
    { key: 'beine', label: 'Beine', slots: ['beine'], variabel: false },
    { key: 'brust', label: 'Brust', slots: ['brust', 'brust-oben'], variabel: true },
    { key: 'vertikal', label: 'Rücken vertikal', slots: ['vertikal'], variabel: true },
    { key: 'horizontal', label: 'Rücken horizontal', slots: ['horizontal'], variabel: true },
    { key: 'seitheben', label: 'Seitheben', slots: ['seitheben'], variabel: false },
    { key: 'arme', label: 'Arme / Ergänzung', slots: ['arme', 'ergaenzung'], variabel: true },
    { key: 'finisher', label: 'Finisher', slots: ['finisher'], variabel: true },
  ];
  const POS_INDEX = Object.fromEntries(POSITIONEN.map((p, i) => [p.key, i]));

  /* ---------- Hilfen ---------- */
  const slotsOf = (ex) => (Array.isArray(ex.slot) ? ex.slot : String(ex.slot || '').split(/\s*[,|]\s*/)).filter(Boolean);
  const fitsPos = (ex, posKey) => {
    const pos = POSITIONEN[POS_INDEX[posKey]];
    return !!pos && slotsOf(ex).some((s) => pos.slots.includes(s));
  };
  const hasGroup = (ex, name) => String(ex.gruppe || '').toLowerCase().split('/').map((s) => s.trim()).includes(name.toLowerCase());
  const catMapOf = (catalog) => (catalog instanceof Map ? catalog : new Map(catalog.map((e) => [e.id, e])));
  const activeOf = (catalog) => [...catMapOf(catalog).values()].filter((e) => e.aktiv !== false);
  const planIds = (plan) => DAYS.flatMap((d) => (plan.days[d] || []).map((e) => e.id));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const runden = (x) => Math.round(x * 2) / 2;   // auf halbe Sätze: keine Scheingenauigkeit
  const fmt = (x) => String(runden(x)).replace('.', ',');

  /* ---------- Katalogdaten lesen ---------- */
  /** Primäre/sekundäre Muskelgruppen einer Übung; ohne eigene Daten aus der Gruppe abgeleitet */
  function musclesOf(ex, cfg = CONFIG) {
    const known = (l) => (Array.isArray(l) ? l : []).filter((k) => cfg.muskeln[k]);
    let primaer = known(ex.primaer), sekundaer = known(ex.sekundaer), quelle = 'katalog';
    if (!primaer.length) {
      const std = cfg.gruppenStandard[ex.gruppe];
      if (std) { primaer = std.primaer.slice(); sekundaer = (Array.isArray(ex.sekundaer) ? known(ex.sekundaer) : std.sekundaer).slice(); quelle = 'gruppe'; }
      else { primaer = []; sekundaer = sekundaer.slice(); quelle = 'keine'; }
    }
    return { primaer, sekundaer: sekundaer.filter((k) => !primaer.includes(k)), quelle };
  }

  /** Probleme im Katalog, die die Qualität des Plans einschränken (leer = alles in Ordnung) */
  function catalogProblems(catalog, cfg = CONFIG) {
    const out = [];
    for (const ex of catMapOf(catalog).values()) {
      const add = (text) => out.push({ id: ex.id, name: ex.name, text });
      if (!slotsOf(ex).length) add('hat keinen Slot und kann keinem Platz im Tag zugeordnet werden');
      if (!(ex.saetze >= 1)) add('hat keine gültige Satzzahl');
      for (const k of [].concat(ex.primaer || [], ex.sekundaer || [])) if (!cfg.muskeln[k]) add(`nennt die unbekannte Muskelgruppe „${k}“`);
      const m = musclesOf(ex, cfg);
      if (m.quelle === 'gruppe') add('hat keine eigenen Muskeldaten (primaer/sekundaer); sie werden aus der Gruppe abgeleitet');
      if (m.quelle === 'keine') add('hat keine Muskeldaten und zählt nicht fürs Wochenvolumen');
      if (ex.bewegung && !cfg.bewegungen[ex.bewegung]) add(`nennt den unbekannten Bewegungstyp „${ex.bewegung}“`);
      if (ex.geraet && !cfg.geraete[ex.geraet]) add(`nennt das unbekannte Gerät „${ex.geraet}“`);
      if (ex.belastung && !cfg.belastung[ex.belastung]) add(`nennt die unbekannte Belastung „${ex.belastung}“`);
    }
    return out;
  }

  /* ---------- Kontext: vorberechnete Übungsdaten (wird pro Katalog zwischengespeichert) ---------- */
  const ctxCache = new WeakMap();
  function getCtx(catalog, cfg = CONFIG) {
    let per = ctxCache.get(catalog);
    if (!per) { per = new Map(); ctxCache.set(catalog, per); }
    let ctx = per.get(cfg);
    if (!ctx) {
      const mus = Object.keys(cfg.muskeln);
      const idx = Object.fromEntries(mus.map((k, i) => [k, i]));
      const syn = Object.fromEntries(Object.entries(cfg.synergien || {}).map(([k, g]) => [k, g.muskeln.filter((m) => idx[m] !== undefined).map((m) => idx[m])]));
      ctx = { cfg, map: catMapOf(catalog), mus, idx, syn, info: new Map() };
      per.set(cfg, ctx);
    }
    return ctx;
  }
  /** Vorberechnete Daten einer Übung: Beitrag pro Satz zu jeder Muskelgruppe */
  function infoOf(ctx, id) {
    let inf = ctx.info.get(id);
    if (inf) return inf;
    const cfg = ctx.cfg, ex = ctx.map.get(id) || null;
    inf = { ex, id, nz: [], prim: [], sek: [], bewegung: null, geraet: 'standard', belastung: 'mittel', grund: false, aufwaerm: 0 };
    if (ex) {
      const m = musclesOf(ex, cfg);
      for (const k of m.primaer) { inf.nz.push([ctx.idx[k], cfg.satzaequivalent.primaer, true]); inf.prim.push(ctx.idx[k]); }
      for (const k of m.sekundaer) { inf.nz.push([ctx.idx[k], cfg.satzaequivalent.sekundaer, false]); inf.sek.push(ctx.idx[k]); }
      inf.bewegung = ex.bewegung || null;
      inf.geraet = cfg.geraete[ex.geraet] ? ex.geraet : 'standard';
      inf.belastung = cfg.belastung[ex.belastung] ? ex.belastung : (ex.typ === 'grund' ? 'mittel' : 'niedrig');
      inf.grund = ex.typ === 'grund';
      inf.aufwaerm = ex.aufwaermSaetze != null ? ex.aufwaermSaetze : (inf.grund ? cfg.belastung[inf.belastung].aufwaermSaetze : 0);
    }
    ctx.info.set(id, inf);
    return inf;
  }

  /* ---------- Trainingsdauer ---------- */
  /** Arbeitszeit eines Satzes in Sekunden */
  function arbeitSek(ex, cfg = CONFIG) {
    const d = cfg.dauer;
    let s;
    if (ex.arbeitSek) s = ex.arbeitSek;
    else if (ex.messung === 'sek') s = ex.wdhMax || ex.wdhMin || 60;
    else { const reps = ex.wdhMax || ex.wdhMin; s = reps ? reps * d.tempoSek + d.satzSetupSek : d.arbeitStandard; }
    return ex.einseitig ? s * 2 : s;
  }
  const wechselSek = (ex, cfg = CONFIG) => (ex.aufbauSek != null ? ex.aufbauSek : (cfg.geraete[ex.geraet] || cfg.geraete.standard).wechselSek);
  /**
   * Sekunden einer Übung ohne Aufwärmsätze: Arbeitssätze + Pausen NUR ZWISCHEN den Sätzen + Wechsel/Aufbau.
   * Negativsätze zählen als zusätzliche Sätze.
   */
  function exerciseSeconds(ex, saetze, cfg = CONFIG) {
    const n = saetze ?? ex.saetze, neg = ex.negativSaetze || 0;
    const pause = ex.pauseSek ?? cfg.dauer.geplantePausenSek;
    return n * arbeitSek(ex, cfg) + neg * cfg.dauer.negativSatzSek + Math.max(0, n + neg - 1) * pause + wechselSek(ex, cfg);
  }
  /**
   * Zeitplan eines Tages in der gegebenen Reihenfolge:
   * allgemeines Warm-up + je Übung (Aufwärmsätze nur für die erste schwere Übung einer Muskelgruppe).
   */
  function dayTimeline(entries, ctx) {
    const cfg = ctx.cfg, d = cfg.dauer;
    const warmed = new Set();
    let sek = d.allgemeinesAufwaermenSek, aufwaermen = d.allgemeinesAufwaermenSek;
    const items = [];
    for (const e of entries) {
      const inf = infoOf(ctx, e.id);
      if (!inf.ex) { items.push({ id: e.id, sek: 0, aufwaermen: 0 }); continue; }
      let w = inf.aufwaerm;
      if (w > 0 && inf.prim.length) {
        const bekannt = inf.prim.filter((i) => warmed.has(i)).length;
        if (bekannt === inf.prim.length) w = 0; else if (bekannt > 0) w = Math.max(0, w - 1);
      }
      for (const i of inf.prim) warmed.add(i);
      for (const i of inf.sek) warmed.add(i);
      const aw = w * d.aufwaermsatzSek;
      const s = exerciseSeconds(inf.ex, e.saetze, cfg) + aw;
      items.push({ id: e.id, sek: s, aufwaermen: aw });
      sek += s; aufwaermen += aw;
    }
    return { sek, minuten: sek / 60, aufwaermenSek: aufwaermen, items };
  }
  const dayMinutes = (entries, catalog, cfg = CONFIG) => dayTimeline(entries, getCtx(catalog, cfg)).minuten;

  /* ---------- Reihenfolge ---------- */
  /** Region mit dem größten Oberkörper-Volumen des Tages (Schwerpunkt), ohne Beine/Core */
  function tagesfokus(entries, ctx) {
    const sum = {};
    for (const e of entries) {
      const inf = infoOf(ctx, e.id);
      for (const [i, f] of inf.nz) {
        const r = ctx.cfg.muskeln[ctx.mus[i]].region;
        if (r !== 'beine' && r !== 'core') sum[r] = (sum[r] || 0) + f * e.saetze;
      }
    }
    return Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0] || null;
  }
  /**
   * Reihenfolge nach Anspruch statt nach fester Kategorie:
   * schwere/technische Grundübungen zuerst, Isolation danach, Finisher (Core) am Ende;
   * bei Gleichstand zuerst der Tagesschwerpunkt, dann große vor kleinen Muskelgruppen.
   */
  function sortDay(entries, catalog, cfg = CONFIG) {
    const ctx = getCtx(catalog, cfg);
    const fokus = tagesfokus(entries, ctx);
    const rank = (e) => {
      const inf = infoOf(ctx, e.id);
      if (e.pos === 'finisher') return [9, 0, 0];
      const klasse = (inf.grund ? 0 : 3) + cfg.belastung[inf.belastung].rang;
      const haupt = inf.prim.length ? cfg.muskeln[ctx.mus[inf.prim[0]]] : null;   // Belastungsschwerpunkt = erste primäre Muskelgruppe
      const imFokus = fokus && haupt && haupt.region === fokus ? 0 : 1;
      const groesse = haupt ? haupt.groesse : 3;
      return [klasse, imFokus, groesse];
    };
    return entries
      .map((e, i) => ({ e, i, r: rank(e) }))
      .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.r[2] - b.r[2] || (POS_INDEX[a.e.pos] ?? 99) - (POS_INDEX[b.e.pos] ?? 99) || a.i - b.i)
      .map((x) => x.e);
  }

  /* ---------- Messen: Volumen, Zeit, Belastung ---------- */
  /** Alle Messwerte eines Plans (Grundlage für Regeln, Qualität und Diagnose) */
  function messen(plan, ctx) {
    const n = ctx.mus.length;
    const woche = new Float64Array(n), direkt = new Float64Array(n);
    const tag = {}, zeit = {}, last = {}, eintraege = {};
    for (const d of DAYS) {
      const entries = plan.days[d] || [];
      const t = new Float64Array(n);
      let ermuedung = 0;
      const list = [];
      for (const e of entries) {
        const inf = infoOf(ctx, e.id);
        const s = e.saetze || 0;
        for (const [i, f, prim] of inf.nz) { t[i] += f * s; woche[i] += f * s; if (prim) direkt[i] += f * s; }
        if (inf.ex) ermuedung += s * ctx.cfg.belastung[inf.belastung].ermuedung;
        list.push({ ...e, day: d, inf, ex: inf.ex || { id: e.id } });
      }
      tag[d] = t; zeit[d] = dayTimeline(entries, ctx); last[d] = ermuedung; eintraege[d] = list;
    }
    const reiz = ctx.cfg.qualitaet.haeufigkeit.reizSchwelle;
    const tage = new Int8Array(n);
    for (let i = 0; i < n; i++) for (const d of DAYS) if (tag[d][i] >= reiz - 1e-9) tage[i]++;
    const synSum = (vec, ids) => ids.reduce((a, i) => a + vec[i], 0);
    const synTag = Object.fromEntries(DAYS.map((d) => [d, Object.fromEntries(Object.entries(ctx.syn).map(([k, ids]) => [k, synSum(tag[d], ids)]))]));
    const synWoche = Object.fromEntries(Object.entries(ctx.syn).map(([k, ids]) => [k, synSum(woche, ids)]));
    return { woche, direkt, tag, tage, zeit, last, eintraege, synTag, synWoche, alle: DAYS.flatMap((d) => eintraege[d]), minutes: Object.fromEntries(DAYS.map((d) => [d, zeit[d].minuten])) };
  }

  /* ---------- Regeln ---------- */
  /** Pflichtregeln: hart. Ein Plan, der eine verletzt, gilt nicht als gültig. */
  const PFLICHT = [
    { key: 'beine', text: 'Wochenpflicht-Übungen (Beine) je genau 1× pro Woche' },
    { key: 'seitheben', text: 'Jeden Tag eine Seitheben-Variante' },
    { key: 'schraegbank', text: 'Schrägbankdrücken mindestens 1× pro Woche' },
    { key: 'bizeps', text: 'Mindestens 1× Bizeps pro Woche' },
    { key: 'trizeps', text: 'Mindestens 1× Trizeps pro Woche (Dips zählen)' },
    { key: 'doppelt', text: 'Keine Übung zweimal pro Woche' },
    { key: 'dauer', text: `Jeder Tag ${CONFIG.dauer.minMin}–${CONFIG.dauer.maxMin} Minuten (inklusive Aufwärmen)` },
  ];
  /** Wunschregeln: werden angestrebt und bei Konflikten nach Gewicht (kleinstes zuerst) zurückgestellt */
  const WUNSCH = Object.keys(CONFIG.wuensche).map((key) => ({ key, text: CONFIG.wuensche[key].text, gewicht: CONFIG.wuensche[key].gewicht }));

  /** Pflichtregeln der Form „mindestens 1 Übung mit …“ (auch der Generator nutzt sie, um gezielt zu wählen) */
  const ANFORDERUNGEN = {
    schraegbank: (x) => slotsOf(x.ex).includes('brust-oben'),
    bizeps: (x, ctx) => x.inf.prim.includes(ctx.idx.bizeps),
    trizeps: (x, ctx) => x.inf.prim.includes(ctx.idx.trizeps),
  };

  function regelnPruefen(M, ctx) {
    const cfg = ctx.cfg, map = ctx.map;
    const ids = M.alle.map((x) => x.id);
    const pflichtBeine = [...map.values()].filter((e) => e.wochenPflicht && e.aktiv !== false);
    const praesenz = (pred) => M.alle.some((x) => pred(x));
    const dauer = cfg.dauer;
    const hintenMin = cfg.muskeln.schulter_hinten ? cfg.muskeln.schulter_hinten.min : 0;
    const iHinten = ctx.idx.schulter_hinten, iCore = ctx.idx.core;
    return {
      beine: pflichtBeine.every((e) => ids.filter((x) => x === e.id).length === 1),
      seitheben: DAYS.every((d) => (M.eintraege[d]).some((x) => fitsPos(x.ex, 'seitheben'))),
      schraegbank: praesenz((x) => ANFORDERUNGEN.schraegbank(x, ctx)),
      bizeps: praesenz((x) => ANFORDERUNGEN.bizeps(x, ctx)),
      trizeps: praesenz((x) => ANFORDERUNGEN.trizeps(x, ctx)),
      doppelt: new Set(ids).size === ids.length,
      dauer: DAYS.every((d) => M.minutes[d] >= dauer.minMin - 1e-9 && M.minutes[d] <= dauer.maxMin + 1e-9),
      hinten: iHinten === undefined || M.woche[iHinten] >= hintenMin - 1e-9,
      schulterdruecken: praesenz((x) => x.inf.bewegung === 'druecken_vertikal'),
      core: iCore === undefined ? true : M.alle.filter((x) => x.inf.prim.includes(iCore)).length >= 2,
    };
  }
  /** Pflichttexte mit den Namen aus dem Katalog */
  function pflichtText(r, ctx) {
    if (r.key !== 'beine') return r.text;
    const names = [...ctx.map.values()].filter((e) => e.wochenPflicht && e.aktiv !== false).map((e) => e.name);
    return names.length ? `${names.join(', ')} je genau 1× pro Woche` : r.text;
  }

  /* ---------- Qualitätsbewertung ---------- */
  const zone = (x, min, max) => (x < min ? (min > 0 ? x / min : 1) : x > max ? Math.max(0, 1 - (x - max) / (max || 1)) : 1);

  function teilVolumen(M, ctx) {
    const q = ctx.cfg.qualitaet.volumen;
    let defekt = 0;
    ctx.mus.forEach((k, i) => {
      const m = ctx.cfg.muskeln[k];
      if (!(m.gewicht > 0)) return;
      const dz = m.direktMin > 0 ? Math.min(1, M.direkt[i] / m.direktMin) : 1;
      defekt += m.gewicht * (1 - (q.anteilGesamt * zone(M.woche[i], m.min, m.max) + q.anteilDirekt * dz));
    });
    return Math.max(0, 1 - defekt / q.refGewicht);
  }
  function teilHaeufigkeit(M, ctx) {
    const q = ctx.cfg.qualitaet.haeufigkeit;
    let defekt = 0;
    ctx.mus.forEach((k, i) => {
      const m = ctx.cfg.muskeln[k];
      if (!(m.frequenzMin > 0)) return;
      const f = Math.min(1, M.tage[i] / m.frequenzMin);
      let sp = 1;
      // Verteilung nur für Muskelgruppen, die ohnehin mehrmals pro Woche trainiert werden sollen
      if (m.frequenzMin >= 2 && M.woche[i] >= 4) {
        const share = Math.max(...DAYS.map((d) => M.tag[d][i])) / M.woche[i];
        if (share > q.maxTagesanteil) sp = Math.max(0, 1 - (share - q.maxTagesanteil) / (1 - q.maxTagesanteil));
      }
      defekt += m.gewicht * (1 - (q.anteilFrequenz * f + (1 - q.anteilFrequenz) * sp));
    });
    return Math.max(0, 1 - defekt / q.refGewicht);
  }
  /** Regeneration: lokale Überlastung, Häufung schwerer Übungen, gleichmäßige Tagesbelastung. Liefert auch die erkannten Überschneidungen. */
  function teilRegeneration(M, ctx) {
    const cfg = ctx.cfg, q = cfg.qualitaet.regeneration;
    let p = 0;
    const ueberschneidungen = [];
    for (const d of DAYS) {
      ctx.mus.forEach((k, i) => {
        const max = cfg.muskeln[k].tagesMax;
        if (max && M.tag[d][i] > max + 1e-9) {
          p += (M.tag[d][i] - max) / max;
          ueberschneidungen.push({ tag: d, muskel: k, text: `Tag ${d}: ${cfg.muskeln[k].label} bekommt ${fmt(M.tag[d][i])} Satzäquivalente in einer Einheit (Richtwert höchstens ${max})` });
        }
      });
      for (const [k, g] of Object.entries(cfg.synergien || {})) {
        const v = M.synTag[d][k];
        if (g.tagesMax && v > g.tagesMax + 1e-9) {
          p += (v - g.tagesMax) / g.tagesMax;
          ueberschneidungen.push({ tag: d, muskel: null, text: `Tag ${d}: ${g.label} summiert ${fmt(v)} Satzäquivalente in einer Einheit (Richtwert höchstens ${g.tagesMax})` });
        }
      }
      const schwer = M.eintraege[d].filter((x) => x.ex.id && x.inf.belastung === 'hoch');
      if (schwer.length > q.maxSchwerProTag) {
        p += 0.3 * (schwer.length - q.maxSchwerProTag);
        ueberschneidungen.push({ tag: d, muskel: null, text: `Tag ${d}: ${schwer.length} schwere Übungen in einer Einheit (Richtwert höchstens ${q.maxSchwerProTag})` });
      }
      for (let a = 0; a < schwer.length; a++) for (let b = a + 1; b < schwer.length; b++) {
        const gemeinsam = schwer[a].inf.prim.filter((i) => schwer[b].inf.prim.includes(i));
        if (gemeinsam.length) {
          p += 0.3;
          ueberschneidungen.push({ tag: d, muskel: ctx.mus[gemeinsam[0]], text: `Tag ${d}: ${schwer[a].ex.name} und ${schwer[b].ex.name} belasten beide ${cfg.muskeln[ctx.mus[gemeinsam[0]]].label} schwer` });
        }
      }
    }
    const loads = DAYS.map((d) => M.last[d]);
    const mean = loads.reduce((a, b) => a + b, 0) / loads.length;
    if (mean > 0) {
      const spread = (Math.max(...loads) - Math.min(...loads)) / mean;
      if (spread > q.tagesBalance) {
        p += spread - q.tagesBalance;
        ueberschneidungen.push({ tag: null, muskel: null, text: `Die Tagesbelastung ist ungleich verteilt (Unterschied ${Math.round(spread * 100)} %)` });
      }
    }
    return { wert: Math.max(0, 1 - p / 1.5), ueberschneidungen };
  }
  function teilReihenfolge(M, ctx) {
    let p = 0;
    const funde = [];
    for (const d of DAYS) {
      const list = M.eintraege[d];
      list.forEach((a, i) => {
        if (!a.ex.id) return;
        if (!a.inf.grund) {
          for (let j = i + 1; j < list.length; j++) {
            const b = list[j];
            if (b.inf.grund && a.inf.prim.some((x) => b.inf.prim.includes(x))) { p += 1; funde.push(`Tag ${d}: ${a.ex.name} steht vor der Grundübung ${b.ex.name} (gleiche Muskelgruppe)`); }
          }
        }
        if (a.pos === 'finisher' && a.inf.prim.includes(ctx.idx.core) && i < list.length - 1 && list.slice(i + 1).some((x) => x.pos !== 'finisher')) { p += 0.5; funde.push(`Tag ${d}: ${a.ex.name} (Core) steht nicht am Ende`); }
        if (a.inf.belastung === 'hoch' && i >= 4) { p += 0.5; funde.push(`Tag ${d}: ${a.ex.name} ist schwer, steht aber erst an Position ${i + 1}`); }
      });
    }
    return { wert: Math.max(0, 1 - p / 1.5), funde };
  }
  function teilDauer(M, ctx) {
    const d = ctx.cfg.dauer;
    return DAYS.reduce((s, day) => {
      const m = M.minutes[day];
      const dist = m < d.zielMin ? d.zielMin - m : m > d.zielMax ? m - d.zielMax : 0;
      return s + Math.max(0, 1 - dist / 15);
    }, 0) / DAYS.length;
  }
  function teilMuster(M) {
    let p = 0;
    const funde = [];
    for (const d of DAYS) {
      const count = {};
      for (const x of M.eintraege[d]) if (x.inf.bewegung) (count[x.inf.bewegung] = count[x.inf.bewegung] || []).push(x.ex.name);
      for (const [b, names] of Object.entries(count)) if (names.length > 1) { p += 0.5 * (names.length - 1); funde.push(`Tag ${d}: ${names.join(' und ')} sind dasselbe Bewegungsmuster`); }
    }
    return { wert: Math.max(0, 1 - p / 1.5), funde };
  }
  /** Gleichgewicht zwischen Gegenspielern im Wochenvolumen (z. B. Drücken : Ziehen) */
  function teilBalance(M, ctx) {
    const list = Object.entries(ctx.cfg.balance || {});
    if (!list.length) return { wert: 1, verhaeltnisse: [] };
    let s = 0;
    const verhaeltnisse = list.map(([key, b]) => {
      const a = M.synWoche[b.a] || 0, c = M.synWoche[b.b] || 0;
      const ratio = c > 0 ? a / c : (a > 0 ? Infinity : 1);
      const w = ratio < b.min ? ratio / b.min : ratio > b.max ? b.max / ratio : 1;
      s += w;
      return { key, label: b.label, verhaeltnis: ratio, min: b.min, max: b.max, ok: w >= 1 };
    });
    return { wert: s / list.length, verhaeltnisse };
  }
  function teilWuensche(ok) {
    let s = 0, w = 0;
    for (const r of WUNSCH) { w += r.gewicht; if (ok[r.key]) s += r.gewicht; }
    return w ? s / w : 1;
  }
  /** Abwechslung gegenüber dem vorherigen Plan (und der Wiederholung über mehrere Pläne). Angepinnte Übungen zählen nicht. */
  function abwechslungMessen(plan, prevPlan, history, ctx) {
    const q = ctx.cfg.qualitaet;
    let neu = 0, austauschbar = 0, mehrfach = 0;
    if (!prevPlan) return { neu, austauschbar, wert: 1, mehrfach };
    const prev = new Set(planIds(prevPlan));
    const aelter = new Set((history || []).flatMap((p) => (p ? planIds(p) : [])));
    for (const d of DAYS) for (const e of plan.days[d] || []) {
      const pos = POSITIONEN[POS_INDEX[e.pos]];
      if (!pos || !pos.variabel || e.pinned) continue;
      austauschbar++;
      if (!prev.has(e.id)) neu++; else if (aelter.has(e.id)) mehrfach++;
    }
    if (!austauschbar) return { neu, austauschbar, wert: 1, mehrfach };
    const anteil = neu / austauschbar, a = q.abwechslung;
    const dist = anteil < a.neuMin ? a.neuMin - anteil : anteil > a.neuMax ? anteil - a.neuMax : 0;
    const wert = Math.max(0, 1 - dist / 0.4) * (1 - q.mehrfachWiederholung * (mehrfach / austauschbar));
    return { neu, austauschbar, wert, mehrfach };
  }

  /**
   * Bewertet einen Plan.
   * Pflichtregeln (ok.*, pflichtFehler) sind getrennt von der Qualität (qualitaet 0–100).
   * score: kleiner = besser; jede verletzte Pflichtregel zählt 1000, danach 100 − Qualität.
   */
  function evaluateCtx(plan, ctx, prevPlan, history) {
    const cfg = ctx.cfg;
    const M = messen(plan, ctx);
    const ok = regelnPruefen(M, ctx);
    const ab = abwechslungMessen(plan, prevPlan, history, ctx);
    ok.abwechslung = !prevPlan || !ab.austauschbar || (ab.neu / ab.austauschbar >= cfg.qualitaet.abwechslung.neuMin && ab.neu / ab.austauschbar <= cfg.qualitaet.abwechslung.neuMax);
    const pflichtFehler = PFLICHT.filter((r) => !ok[r.key]).map((r) => ({ key: r.key, text: pflichtText(r, ctx) }));
    const wunschFehler = WUNSCH.filter((r) => !ok[r.key]);
    const reg = teilRegeneration(M, ctx), reihe = teilReihenfolge(M, ctx), muster = teilMuster(M), bal = teilBalance(M, ctx);
    const teile = {
      volumen: teilVolumen(M, ctx), haeufigkeit: teilHaeufigkeit(M, ctx), regeneration: reg.wert,
      reihenfolge: reihe.wert, dauer: teilDauer(M, ctx), wuensche: teilWuensche(ok), muster: muster.wert, balance: bal.wert,
    };
    const g = cfg.qualitaet.gewichte;
    let struktur = 0;
    for (const k of Object.keys(g)) struktur += g[k] * teile[k];
    const ag = cfg.qualitaet.abwechslungGewicht;
    const qualitaet = 100 * struktur * (1 - ag + ag * ab.wert);
    return {
      ok, pflichtFehler, wunschFehler, pflichtOk: pflichtFehler.length === 0,
      minutes: M.minutes, qualitaet, struktur: 100 * struktur, teile, abwechslung: ab.wert,
      score: pflichtFehler.length * 1000 + (100 - qualitaet),
      neu: ab.neu, austauschbar: ab.austauschbar, mehrfach: ab.mehrfach,
      _M: M, _reg: reg, _reihe: reihe, _muster: muster, _bal: bal,
    };
  }
  function evaluate(plan, catalog, prevPlan, opts = {}) {
    return evaluateCtx(plan, getCtx(catalog, opts.config || CONFIG), prevPlan || null, opts.history);
  }

  /* ---------- Tauschen: Ähnlichkeit zweier Übungen (Trainingsfunktion) ---------- */
  function aehnlichkeit(a, b, cfg = CONFIG) {
    const w = cfg.tausch.aehnlichkeit;
    const ma = musclesOf(a, cfg), mb = musclesOf(b, cfg);
    const jac = (x, y) => { const u = new Set([...x, ...y]); return u.size ? x.filter((k) => y.includes(k)).length / u.size : 1; };
    const rang = (e) => (cfg.belastung[e.belastung] || cfg.belastung.mittel).rang;
    const bel = 1 - Math.min(1, Math.abs(rang(a) - rang(b)) / 2);
    return w.bewegung * (a.bewegung && a.bewegung === b.bewegung ? 1 : 0)
      + w.primaer * jac(ma.primaer, mb.primaer) + w.sekundaer * jac(ma.sekundaer, mb.sekundaer)
      + w.geraet * (a.geraet && a.geraet === b.geraet ? 1 : 0) + w.typ * (a.typ === b.typ ? 1 : 0) + w.belastung * bel;
  }

  /* ---------- Diagnose ---------- */
  const urteil = (q) => (q >= 92 ? 'sehr gut' : q >= 85 ? 'gut' : q >= 70 ? 'brauchbar' : 'schwach');
  /**
   * Menschenlesbare Diagnose eines Plans. Alle Werte sind Richtwerte (Satzäquivalente),
   * keine exakten physiologischen Aussagen.
   */
  function diagnose(plan, catalog, prevPlan, opts = {}) {
    const ctx = getCtx(catalog, opts.config || CONFIG), cfg = ctx.cfg;
    const ev = evaluateCtx(plan, ctx, prevPlan || null, opts.history);
    const M = ev._M;
    const muskeln = ctx.mus.map((k, i) => {
      const m = cfg.muskeln[k];
      const gesamt = M.woche[i], direkt = M.direkt[i];
      let status = 'ok';
      if (gesamt < m.min - 1e-9) status = 'unter'; else if (gesamt > m.max + 1e-9) status = 'ueber';
      const proTag = Object.fromEntries(DAYS.map((d) => [d, M.tag[d][i]]));
      return { key: k, label: m.label, region: m.region, gesamt, direkt, indirekt: gesamt - direkt, ziel: [m.min, m.max], direktMin: m.direktMin, tage: M.tage[i], frequenzMin: m.frequenzMin, proTag, status };
    });
    const tage = Object.fromEntries(DAYS.map((d) => {
      const list = plan.days[d] || [];
      const fokus = tagesfokus(list, ctx);
      const anker = M.eintraege[d].find((x) => x.inf.prim.some((i) => cfg.muskeln[ctx.mus[i]].region === 'beine') && x.inf.belastung !== 'niedrig');
      const sorted = sortDay(list, ctx.map, cfg);
      return [d, {
        minuten: M.minutes[d], aufwaermenMin: M.zeit[d].aufwaermenSek / 60, belastung: M.last[d],
        schwerpunkt: [anker ? anker.ex.name : null, fokus ? regionLabel(fokus) : null].filter(Boolean).join(' · '),
        uebungen: list.length, reihenfolgeOk: sorted.every((e, i) => e.id === list[i].id),
      }];
    }));
    const hinweise = [];
    for (const m of muskeln) {
      if (m.status === 'unter') hinweise.push(`${m.label}: ${fmt(m.gesamt)} Satzäquivalente pro Woche, Richtwert ab ${m.ziel[0]} – eher zu wenig.`);
      else if (m.status === 'ueber') hinweise.push(`${m.label}: ${fmt(m.gesamt)} Satzäquivalente pro Woche, Richtwert bis ${m.ziel[1]} – eher zu viel.`);
      if (m.direktMin > 0 && m.direkt < m.direktMin - 1e-9) hinweise.push(`${m.label}: nur ${fmt(m.direkt)} direkte Sätze (Richtwert ${m.direktMin}); der Rest kommt indirekt aus anderen Übungen.`);
      if (m.frequenzMin > 0 && m.tage < m.frequenzMin) hinweise.push(`${m.label}: bekommt nur an ${m.tage} von 3 Tagen einen spürbaren Reiz (Richtwert ${m.frequenzMin}).`);
    }
    for (const b of ev._bal.verhaeltnisse) if (!b.ok) hinweise.push(`${b.label}: Verhältnis ${String(Math.round(b.verhaeltnis * 100) / 100).replace('.', ',')} (Richtwert ${b.min}–${b.max}) – ${b.verhaeltnis < b.min ? 'eher zu wenig' : 'eher zu viel'} der ersten Seite.`);
    for (const u of ev._reg.ueberschneidungen) hinweise.push(u.text + '.');
    for (const t of ev._reihe.funde) hinweise.push(t + '.');
    for (const t of ev._muster.funde) hinweise.push(t + '.');
    for (const d of DAYS) {
      const m = M.minutes[d];
      if (m > cfg.dauer.zielMax) hinweise.push(`Tag ${d}: ca. ${Math.round(m)} min, über dem Wunschbereich ${cfg.dauer.zielMin}–${cfg.dauer.zielMax} min.`);
      else if (m < cfg.dauer.zielMin) hinweise.push(`Tag ${d}: ca. ${Math.round(m)} min, unter dem Wunschbereich ${cfg.dauer.zielMin}–${cfg.dauer.zielMax} min.`);
    }
    for (const w of ev.wunschFehler) hinweise.push(`Wunsch nicht erfüllt: ${w.text}.`);
    if (ev.austauschbar) hinweise.push(`${ev.neu} von ${ev.austauschbar} austauschbaren Übungen sind neu gegenüber dem vorherigen Plan.`);
    const staerken = [];
    if (ev.teile.volumen >= 0.9) staerken.push('Das Wochenvolumen liegt für fast alle Muskelgruppen im Richtwert.');
    if (ev.teile.regeneration >= 0.9) staerken.push('Die Belastung ist gleichmäßig verteilt, ohne auffällige Überschneidungen.');
    return {
      qualitaet: ev.qualitaet, urteil: urteil(ev.qualitaet), teile: ev.teile, abwechslung: ev.abwechslung,
      pflicht: PFLICHT.map((r) => ({ key: r.key, text: pflichtText(r, ctx), ok: ev.ok[r.key] })),
      wuensche: WUNSCH.map((r) => ({ key: r.key, text: r.text, ok: ev.ok[r.key] })),
      tage, muskeln, balance: ev._bal.verhaeltnisse, ueberschneidungen: ev._reg.ueberschneidungen, hinweise, staerken,
      hinweisText: 'Richtwerte für 3 Ganzkörper-Einheiten pro Woche, keine exakten physiologischen Grenzen. Satzäquivalente: direkter Satz = 1, indirekter Satz = 0,5.',
    };
  }
  const regionLabel = (r) => ({ druck: 'Drücken (Brust)', zug: 'Rücken', schulter: 'Schulter', arme: 'Arme' }[r] || r);

  const api = {
    DAYS, POSITIONEN, POS_INDEX, PFLICHT, WUNSCH,
    slotsOf, fitsPos, hasGroup, catMapOf, activeOf, planIds,
    musclesOf, catalogProblems, getCtx, infoOf,
    arbeitSek, wechselSek, exerciseSeconds, dayTimeline, dayMinutes,
    tagesfokus, sortDay, messen, evaluate, evaluateCtx, aehnlichkeit, diagnose, urteil,
    ANFORDERUNGEN, volumenWert: teilVolumen, regionLabel,
  };
  if (isNode) module.exports = api;
  else root.Analysis = api;
})(typeof self !== 'undefined' ? self : this);
