/*
 * Plan-Generator: verteilt die Übungen aus dem Katalog auf die Tage A, B, C.
 * Läuft im Browser (window.Generator) und in Node (require) für die Unit-Tests.
 *
 * Aufgabenteilung:
 *   catalog.js   Übungen und ihre Daten          config.js    alle Zahlen, Gewichte, Zielwerte
 *   analysis.js  messen, Regeln, Qualität, Diagnose
 *   generator.js (diese Datei) bauen, suchen, kürzen, reparieren, tauschen
 *
 * Ein Plan: { createdAt, days: { A: [Eintrag], B: [...], C: [...] } }
 * Eintrag:  { id, pos, saetze, optional?: 'extra' | 'finisher', pinned?: true }
 *
 * Ablauf von generate(): mehrere zufällige Startpläne (gewichtet nach fehlendem Wochenvolumen),
 * Pflichtregeln hart prüfen (sonst reparieren), alle gültigen Kandidaten nach Qualität bewerten,
 * die besten lokal verbessern und den qualitativ besten wählen (bei Gleichstand entscheidet der Zufall).
 */
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const A = isNode ? require('./analysis.js') : root.Analysis;
  const { CONFIG } = isNode ? require('./config.js') : root.TrainingConfig;
  const { DAYS, POSITIONEN, POS_INDEX, slotsOf, fitsPos, hasGroup, catMapOf, activeOf, planIds } = A;

  /** Kompatibilität: Dauergrenzen in Minuten */
  const DAUER = { ...CONFIG.dauer, zielMin: CONFIG.dauer.zielMin, zielMax: CONFIG.dauer.zielMax };

  /* ---------- Hilfen ---------- */
  function makeRng(seed) {
    // mulberry32: kleiner, reproduzierbarer Zufallsgenerator für Tests
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffled(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const clonePlan = (plan) => ({ ...plan, days: Object.fromEntries(DAYS.map((d) => [d, (plan.days[d] || []).map((e) => ({ ...e }))])) });
  const flat = (days, except) => DAYS.filter((d) => d !== except).flatMap((d) => (days[d] || []).filter(Boolean));
  const signature = (plan) => DAYS.map((d) => (plan.days[d] || []).map((e) => `${e.id}:${e.saetze}`).sort().join(',')).join('|');

  /* ---------- Wochenvolumen als einfache Vektoren (für schnelle Rechnungen) ---------- */
  const newVol = (ctx) => ({ woche: new Float64Array(ctx.mus.length), direkt: new Float64Array(ctx.mus.length) });
  function volAdd(vol, inf, sets) { for (const [i, f, prim] of inf.nz) { vol.woche[i] += f * sets; if (prim) vol.direkt[i] += f * sets; } }
  const volCopy = (v) => ({ woche: v.woche.slice(), direkt: v.direkt.slice() });
  function volOf(entries, ctx) { const v = newVol(ctx); for (const e of entries) volAdd(v, A.infoOf(ctx, e.id), e.saetze || 0); return v; }

  /** Nutzen einer Übung für das Wochenvolumen: deckt fehlendes Volumen ab (+), erzeugt Überschuss (−) */
  function gain(ctx, inf, sets, vol) {
    let g = 0;
    for (const [i, f, prim] of inf.nz) {
      const m = ctx.cfg.muskeln[ctx.mus[i]];
      if (!(m.gewicht > 0)) continue;
      const add = f * sets;
      if (m.min > 0) g += m.gewicht * Math.min(add, Math.max(0, m.min - vol.woche[i])) / m.min;
      if (prim && m.direktMin > 0) g += 0.5 * m.gewicht * Math.min(add, Math.max(0, m.direktMin - vol.direkt[i])) / m.direktMin;
      const ueber = Math.max(0, vol.woche[i] + add - m.max) - Math.max(0, vol.woche[i] - m.max);
      if (ueber > 0) g -= m.gewicht * ueber / m.max;
    }
    return g;
  }

  /* ---------- Tag kürzen ---------- */
  /** Untergrenze der Sätze, bis zu der eine Übung gekürzt werden darf */
  const satzFloor = (ex, cfg) => Math.min(ex.saetze ?? 3, (cfg.dauer.saetzeMin[ex.typ] ?? 3));

  /**
   * Kürzt einen zu langen Tag (über der Obergrenze) in dieser Reihenfolge:
   *   1. unnötiges Zusatzvolumen: optionale Übungen, deren Volumen die Woche nicht braucht
   *   2. Sätze reduzieren (nur bis zur sinnvollen Untergrenze), dort, wo am wenigsten Volumen verloren geht
   *   3. optionale Ergänzungsübungen (Zusatz, Finisher) entfernen
   *   4. zuletzt Übungen entfernen, die nur Wünsche bedienen (Pflichtregeln und keepIds bleiben)
   * opts.others: Einträge der anderen Tage (für das Wochenvolumen)
   */
  function fitDay(entries, catalog, keepIds, opts = {}) {
    const cfg = opts.config || CONFIG;
    const ctx = A.getCtx(catalog, cfg);
    const keep = new Set(keepIds || []);
    let list = entries.map((e) => ({ ...e }));
    const others = volOf(opts.others || [], ctx);
    const minutes = (l) => A.dayTimeline(A.sortDay(l, ctx.map, cfg), ctx).minuten;
    const volOfDay = (l) => { const v = volCopy(others); for (const e of l) volAdd(v, A.infoOf(ctx, e.id), e.saetze || 0); return v; };
    let guard = 0;
    while (minutes(list) > cfg.dauer.maxMin && guard++ < 80) {
      const vol = volOfDay(list);
      const base = A.volumenWert(vol, ctx);
      const lossOf = (e, sets) => { const v = volCopy(vol); volAdd(v, A.infoOf(ctx, e.id), -sets); return base - A.volumenWert(v, ctx); };
      const free = list.filter((e) => !keep.has(e.id) && !e.pinned);
      // 1. unnötiges Zusatzvolumen
      const slack = (e) => {
        const inf = A.infoOf(ctx, e.id);
        let s = Infinity;
        for (const [i, f, prim] of inf.nz) {
          const m = cfg.muskeln[ctx.mus[i]];
          if (m.min > 0) s = Math.min(s, vol.woche[i] - f * e.saetze - m.min);
          if (prim && m.direktMin > 0) s = Math.min(s, vol.direkt[i] - f * e.saetze - m.direktMin);
        }
        return s;
      };
      const unnoetig = free.filter((e) => e.optional && slack(e) >= 0).sort((a, b) => slack(b) - slack(a))[0];
      if (unnoetig) { list.splice(list.indexOf(unnoetig), 1); continue; }
      // 2. Sätze reduzieren
      const kuerzbar = free.filter((e) => ctx.map.has(e.id) && e.saetze > satzFloor(ctx.map.get(e.id), cfg));
      if (kuerzbar.length) {
        kuerzbar.sort((a, b) => lossOf(a, 1) - lossOf(b, 1) || b.saetze - a.saetze);
        kuerzbar[0].saetze -= 1;
        continue;
      }
      // 3. optionale Ergänzungen entfernen (kleinster Verlust zuerst)
      const optional = free.filter((e) => e.optional).sort((a, b) => lossOf(a, a.saetze) - lossOf(b, b.saetze));
      if (optional.length) { list.splice(list.indexOf(optional[0]), 1); continue; }
      // 4. Übungen, die nur Wünsche bedienen: nie Pflichtplätze (Beine, Seitheben) oder Pflichtübungen
      const dispensable = free.filter((e) => {
        if (e.pos === 'beine' || e.pos === 'seitheben') return false;
        const x = { ex: ctx.map.get(e.id) || { id: e.id }, inf: A.infoOf(ctx, e.id) };
        return !Object.values(A.ANFORDERUNGEN).some((f) => f(x, ctx));
      }).sort((a, b) => lossOf(a, a.saetze) - lossOf(b, b.saetze));
      if (dispensable.length) { list.splice(list.indexOf(dispensable[0]), 1); continue; }
      break;
    }
    return A.sortDay(list, ctx.map, cfg);
  }

  /* ---------- Bewerten (Kurzformen) ---------- */
  const evaluate = A.evaluate;
  const evalPlan = (plan, env) => A.evaluateCtx(plan, env.ctx, env.prevPlan, env.history);
  const dayOthers = (days, d) => flat(days, d);

  /* ---------- Generieren ---------- */
  /** Zufällige Auswahl mit Gewichten */
  function weightedPick(cands, weights, rng) {
    if (!cands.length) return null;
    let r = rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < cands.length; i++) { r -= weights[i]; if (r < 0) return cands[i]; }
    return cands[cands.length - 1];
  }

  /** Ein zufälliger Startplan: je Position ein Platz pro Tag, gewichtet nach fehlendem Volumen; danach sinnvolle Zusätze */
  function buildAttempt(env, pinnedPlan) {
    const { ctx, active, prevIds, rng } = env;
    const cfg = ctx.cfg, S = cfg.suche, map = ctx.map;
    const days = Object.fromEntries(DAYS.map((d) => [d, (pinnedPlan[d] || []).map((e) => ({ ...e }))]));
    const used = new Set(DAYS.flatMap((d) => days[d].map((e) => e.id)));
    const keepFor = (d) => (pinnedPlan[d] || []).map((e) => e.id);
    const vol = volOf(flat(days), ctx);
    const regionen = shuffled(['druck', 'zug', 'schulter'], rng);
    const fokus = Object.fromEntries(DAYS.map((d, i) => [d, regionen[i % regionen.length]]));
    const anf = Object.keys(A.ANFORDERUNGEN);
    const xOf = (ex) => ({ ex, inf: A.infoOf(ctx, ex.id) });
    const erfuellt = (k) => flat(days).some((e) => map.has(e.id) && A.ANFORDERUNGEN[k](xOf(map.get(e.id)), ctx));

    const pick = (posKey, day, tageUebrig) => {
      let cands = active.filter((ex) => !used.has(ex.id) && fitsPos(ex, posKey));
      if (posKey === 'beine') {
        const pflicht = cands.filter((ex) => ex.wochenPflicht);
        if (pflicht.length) cands = pflicht;
      }
      // Pflicht-Anforderungen (Schrägbank, Bizeps, Trizeps) gezielt erfüllen, solange genug Plätze übrig sind
      const offen = anf.filter((k) => !erfuellt(k)).map((k) => ({ k, sub: cands.filter((ex) => A.ANFORDERUNGEN[k](xOf(ex), ctx)) })).filter((o) => o.sub.length);
      if (offen.length && offen.length >= tageUebrig) cands = offen[Math.floor(rng() * offen.length)].sub;
      const weights = cands.map((ex) => {
        const inf = A.infoOf(ctx, ex.id);
        const g = gain(ctx, inf, ex.saetze, vol);
        const imFokus = (posKey === 'arme' || posKey === 'finisher') && inf.prim.length > 0 && cfg.muskeln[ctx.mus[inf.prim[0]]].region === fokus[day];
        return (prevIds.has(ex.id) ? S.kontinuitaet : 1) * Math.max(0.05, 1 + S.bedarfGewicht * g) * (imFokus ? S.fokusBonus : 1);
      });
      const ex = weightedPick(cands, weights, rng);
      if (ex) { used.add(ex.id); volAdd(vol, A.infoOf(ctx, ex.id), ex.saetze); }
      return ex;
    };

    for (const pos of POSITIONEN) {
      const order = shuffled(DAYS, rng).filter((d) => !days[d].some((e) => e.pos === pos.key));
      order.forEach((d, k) => {
        const ex = pick(pos.key, d, order.length - k);
        if (!ex) return;
        const entry = { id: ex.id, pos: pos.key, saetze: ex.saetze };
        if (pos.key === 'finisher') entry.optional = 'finisher';
        days[d].push(entry);
      });
    }
    for (const d of DAYS) days[d] = fitDay(days[d], map, keepFor(d), { others: dayOthers(days, d), config: cfg });

    // Zusatzübungen nur, wenn sie die Qualität spürbar verbessern (kein unnötiges Zusatzvolumen)
    for (let n = 0; n < S.maxZusatz; n++) {
      const best = bestExtra(env, days, used, keepFor);
      if (!best) break;
      used.add(best.id);
      days[best.day] = best.entries;
    }
    return { days };
  }

  /** Beste Zusatzübung (Platz „Arme / Ergänzung“) mit ihrem Tag; null, wenn keine genug bringt */
  function bestExtra(env, days, used, keepFor, onlyUnused) {
    const { ctx, active, rng } = env;
    const cfg = ctx.cfg, S = cfg.suche, map = ctx.map;
    const vol = volOf(flat(days), ctx);
    const base = A.volumenWert(vol, ctx);
    const cands = active.filter((ex) => !used.has(ex.id) && fitsPos(ex, 'arme'))
      .map((ex) => { const v = volCopy(vol); volAdd(v, A.infoOf(ctx, ex.id), ex.saetze); return { ex, d: A.volumenWert(v, ctx) - base }; })
      .filter((x) => x.d > 0.002).sort((a, b) => b.d - a.d).slice(0, 5);
    if (!cands.length) return null;
    const q0 = evalPlan({ days }, env).qualitaet;
    const found = [];
    for (const { ex } of cands) {
      for (const d of DAYS) {
        if (days[d].filter((e) => e.optional === 'extra' || e.pos === 'arme').length >= 1 + S.maxZusatzProTag) continue;
        const entries = fitDay([...days[d], { id: ex.id, pos: 'arme', saetze: ex.saetze, optional: 'extra' }], map, keepFor(d), { others: dayOthers(days, d), config: cfg });
        if (!entries.some((e) => e.id === ex.id)) continue;
        const g = evalPlan({ days: { ...days, [d]: entries } }, env).qualitaet - q0;
        if (g >= S.zusatzMinGewinn) found.push({ id: ex.id, day: d, entries, g });
      }
    }
    if (!found.length) return null;
    const top = Math.max(...found.map((f) => f.g));
    const pool = found.filter((f) => f.g >= 0.7 * top);
    return pool[Math.floor(rng() * pool.length)];
  }

  /** Lokale Verbesserung: Ersetzen, Tauschen zwischen Tagen, Satz kürzen, Zusatz entfernen */
  function improve(plan, env, pinnedIds) {
    const { ctx, active } = env;
    const cfg = ctx.cfg, map = ctx.map;
    let cur = plan;
    let ev = evalPlan(cur, env);
    const isLocked = (e) => e.pinned || (pinnedIds && pinnedIds.has(e.id));
    for (let round = 0; round < cfg.suche.verbesserungsRunden; round++) {
      let best = null;
      const consider = (next) => {
        const e2 = evalPlan(next, env);
        if (e2.score < (best ? best.ev.score : ev.score) - 1e-6) best = { plan: next, ev: e2 };
      };
      const refit = (p, d) => { p.days[d] = fitDay(p.days[d], map, [], { others: dayOthers(p.days, d), config: cfg }); return p; };
      const usedAll = new Set(planIds(cur));
      for (const d of DAYS) {
        cur.days[d].forEach((e, i) => {
          if (isLocked(e)) return;
          for (const ex of active) {
            if (usedAll.has(ex.id) || !fitsPos(ex, e.pos)) continue;
            const next = clonePlan(cur);
            next.days[d][i] = { ...e, id: ex.id, saetze: ex.saetze };
            consider(refit(next, d));
          }
          const exE = map.get(e.id);
          if (exE && e.saetze > satzFloor(exE, cfg)) { const next = clonePlan(cur); next.days[d][i].saetze -= 1; consider(next); }
          if (e.optional) { const next = clonePlan(cur); next.days[d].splice(i, 1); consider(next); }
        });
      }
      for (const pos of POSITIONEN) for (let a = 0; a < DAYS.length; a++) for (let b = a + 1; b < DAYS.length; b++) {
        const da = DAYS[a], db = DAYS[b];
        const ia = cur.days[da].findIndex((e) => e.pos === pos.key), ib = cur.days[db].findIndex((e) => e.pos === pos.key);
        if (ia < 0 || ib < 0 || isLocked(cur.days[da][ia]) || isLocked(cur.days[db][ib])) continue;
        const next = clonePlan(cur);
        const x = next.days[da][ia], y = next.days[db][ib];
        [x.id, y.id] = [y.id, x.id];
        [x.saetze, y.saetze] = [y.saetze, x.saetze];
        consider(refit(refit(next, da), db));
      }
      if (!best || !best.ev.pflichtOk) break;
      cur = best.plan; ev = best.ev;
    }
    return { plan: cur, ev };
  }

  /** Meldungen zu Pflichtregeln, die mit dem aktiven Katalog nicht erfüllbar sind */
  function machbarkeit(catalog, cfg = CONFIG) {
    const ctx = A.getCtx(catalog, cfg);
    const act = activeOf(ctx.map);
    const out = [];
    const seit = act.filter((ex) => fitsPos(ex, 'seitheben')).length;
    if (seit < DAYS.length) out.push({ key: 'seitheben', text: `„Jeden Tag eine Seitheben-Variante“ braucht ohne Doppelung mindestens ${DAYS.length} aktive Seitheben-Übungen, aktiv sind ${seit}.` });
    const pflichtUebungen = act.filter((ex) => ex.wochenPflicht);
    for (const ex of pflichtUebungen) if (!POSITIONEN.some((p) => fitsPos(ex, p.key))) out.push({ key: 'beine', text: `${ex.name} ist Wochenpflicht, hat aber keinen Platz im Tag (Slot fehlt).` });
    // Wochenpflicht-Übungen, die nur auf einen einzigen Platz passen, brauchen dort je einen der DAYS.length Plätze
    for (const pos of POSITIONEN) {
      const nur = pflichtUebungen.filter((ex) => fitsPos(ex, pos.key) && POSITIONEN.filter((p) => fitsPos(ex, p.key)).length === 1);
      if (nur.length > DAYS.length) out.push({ key: 'beine', text: `${nur.length} Übungen sind Wochenpflicht (je genau 1×) und passen nur auf den Platz „${pos.label}“, der Plan hat dort aber nur ${DAYS.length} Plätze.` });
    }
    for (const k of Object.keys(A.ANFORDERUNGEN)) {
      const r = A.PFLICHT.find((p) => p.key === k);
      if (!act.some((ex) => A.ANFORDERUNGEN[k]({ ex, inf: A.infoOf(ctx, ex.id) }, ctx))) out.push({ key: k, text: `Im aktiven Katalog gibt es keine Übung für die Regel „${r.text}“.` });
    }
    return out;
  }

  /**
   * Erzeugt einen neuen Plan. Angepinnte Übungen aus `pinnedFrom` bleiben an ihrem Tag.
   * Optionen: rng, maxAttempts, prevPlan, history (ältere Pläne), pinnedFrom, config.
   * Rückgabe: { plan, evaluation, attempts, gueltig, meldungen }.
   * Ein Plan, der Pflichtregeln verletzt, wird nie stillschweigend geliefert: gueltig ist dann false,
   * evaluation.pflichtFehler und meldungen nennen, was nicht erfüllt werden kann.
   */
  function generate(catalog, opts = {}) {
    const cfg = opts.config || CONFIG, S = cfg.suche;
    const rng = opts.rng || Math.random;
    const maxAttempts = opts.maxAttempts || S.versuche;
    const map = catMapOf(catalog);
    const ctx = A.getCtx(map, cfg);
    const active = activeOf(map);
    const prevPlan = opts.prevPlan || null;
    const history = opts.history || [];
    const env = { ctx, active, rng, prevPlan, history, prevIds: new Set(prevPlan ? planIds(prevPlan) : []) };
    const pinnedPlan = {};
    for (const d of DAYS) {
      pinnedPlan[d] = ((opts.pinnedFrom && opts.pinnedFrom.days[d]) || [])
        .filter((e) => e.pinned && map.has(e.id))
        .map((e) => ({ ...e, saetze: map.get(e.id).saetze }));
    }
    const pinnedIds = new Set(DAYS.flatMap((d) => pinnedPlan[d].map((e) => e.id)));
    const locked = Object.fromEntries(DAYS.map((d) => [d, pinnedPlan[d].map((e) => e.id)]));

    const seen = new Set(), pool = [];
    let attempts = 0, seitBester = 0, bester = Infinity;
    for (; attempts < maxAttempts; attempts++) {
      let plan = buildAttempt(env, pinnedPlan);
      let ev = evalPlan(plan, env);
      if (!ev.pflichtOk) { plan = repair(plan, map, { locked, config: cfg, prevPlan, history }); ev = evalPlan(plan, env); }
      const sig = signature(plan);
      if (seen.has(sig)) { seitBester++; continue; }   // nahezu identische Kandidaten nicht doppelt bewerten
      seen.add(sig);
      pool.push({ plan, ev });
      if (ev.score < bester - 1e-9) { bester = ev.score; seitBester = 0; } else seitBester++;
      if (pool.filter((c) => c.ev.pflichtOk).length >= S.mindestGueltige && seitBester >= S.stagnation) break;
    }
    pool.sort((a, b) => a.ev.score - b.ev.score);
    for (const c of pool.slice(0, S.topK)) {
      const imp = improve(c.plan, env, pinnedIds);
      const sig = signature(imp.plan);
      if (!seen.has(sig)) { seen.add(sig); pool.push({ plan: imp.plan, ev: imp.ev }); }
    }
    pool.sort((a, b) => a.ev.score - b.ev.score);
    const gleich = pool.filter((c) => c.ev.pflichtOk === pool[0].ev.pflichtOk && c.ev.score - pool[0].ev.score <= S.gleichwertig);
    const chosen = gleich[Math.floor(rng() * gleich.length)];
    chosen.plan.createdAt = Date.now();
    const meldungen = machbarkeit(map, cfg).map((m) => m.text);
    if (!chosen.ev.pflichtOk) for (const f of chosen.ev.pflichtFehler) if (!meldungen.some((t) => t.includes(f.text))) meldungen.push(`Nicht erfüllt: ${f.text}`);
    return { plan: chosen.plan, evaluation: chosen.ev, attempts: Math.min(attempts + 1, maxAttempts), kandidaten: pool.length, gueltig: chosen.ev.pflichtOk, meldungen };
  }

  /* ---------- Tauschen ---------- */
  /** Sätze auf Katalogwert zurücksetzen und Tag neu einpassen */
  function refitDay(entries, map, keepIds, opts) {
    return fitDay(entries.map((e) => ({ ...e, saetze: map.has(e.id) ? map.get(e.id).saetze : e.saetze })), map, keepIds, opts);
  }

  /**
   * Setzt newId an Tag/Index. Steht newId schon an anderer Stelle im Plan,
   * bekommt diese Stelle die bisherige Übung (direkter Tausch), sonst wird sie frei.
   */
  function placeExercise(plan, day, index, newId, catalog, keepIds, opts = {}) {
    const map = catMapOf(catalog);
    const next = clonePlan(plan);
    const old = next.days[day][index];
    const ex = map.get(newId);
    let where = null;
    for (const d of DAYS) next.days[d].forEach((e, i) => { if (e.id === newId && !(d === day && i === index)) where = { d, i }; });
    const entry = { id: newId, pos: old.pos, saetze: ex.saetze };
    if (old.optional) entry.optional = old.optional;
    if (old.pinned) entry.pinned = true;
    next.days[day][index] = entry;
    const changed = new Set([day]);
    if (where) {
      const other = next.days[where.d][where.i];
      const oldEx = map.get(old.id);
      if (oldEx && oldEx.aktiv !== false && fitsPos(oldEx, other.pos)) {
        const back = { id: old.id, pos: other.pos, saetze: oldEx.saetze };
        if (other.optional) back.optional = other.optional;
        if (other.pinned) back.pinned = true;
        next.days[where.d][where.i] = back;
      } else {
        next.days[where.d][where.i] = null;       // Platz wird bei der Reparatur neu belegt
      }
      changed.add(where.d);
    }
    for (const d of changed) {
      const entries = next.days[d].filter(Boolean);
      next.days[d] = refitDay(entries, map, d === day ? [newId, ...(keepIds || [])] : keepIds, { others: dayOthers(next.days, d), config: opts.config });
    }
    return next;
  }

  /**
   * Ziel der Reparatur (kleiner = besser): Pflichtregeln, vorher erfüllte Wünsche und ein Qualitätsverlust
   * über die Toleranz hinaus. So werden nur so viele andere Übungen geändert, wie nötig sind.
   */
  function ruleScore(ev, rep) {
    const wunsch = ev.wunschFehler.filter((r) => rep.wunschVorher.has(r.key)).reduce((s, r) => s + r.gewicht, 0);
    return ev.pflichtFehler.length * 1000 + wunsch + Math.max(0, rep.qualitaetVorher - ev.qualitaet - rep.toleranz);
  }

  /** Fehlende Pflichtplätze (Beine … Arme/Ergänzung) eines Tages mit der besten freien Übung füllen */
  function fillGaps(plan, map, lockedKeys, rep) {
    let cur = plan;
    for (const d of DAYS) {
      for (const pos of POSITIONEN) {
        if (pos.key === 'finisher' || cur.days[d].some((e) => e.pos === pos.key)) continue;
        const used = new Set(planIds(cur));
        let best = null;
        for (const ex of activeOf(map)) {
          if (used.has(ex.id) || !fitsPos(ex, pos.key)) continue;
          const next = clonePlan(cur);
          next.days[d] = refitDay([...next.days[d], { id: ex.id, pos: pos.key, saetze: ex.saetze }], map, lockedKeys[d], { others: dayOthers(next.days, d), config: rep.config });
          const sc = A.evaluate(next, map, rep.prevPlan, { config: rep.config, history: rep.history }).score;
          if (!best || sc < best.sc) best = { plan: next, sc };
        }
        if (best) cur = best.plan;
      }
    }
    return cur;
  }

  /**
   * Passt die übrigen Übungen so an, dass die Regeln wieder stimmen.
   * Gesperrt (locked) bleiben: die gerade gewählte Übung und angepinnte Übungen.
   * Schrittweise die jeweils beste Einzeländerung (Ersetzen, Tauschen zwischen Tagen, Zusatz);
   * eine Änderung muss mindestens `tausch.minGewinn` bringen, damit nicht unnötig viel verändert wird.
   */
  function repair(plan, catalog, opts = {}) {
    const map = catMapOf(catalog);
    const cfg = opts.config || CONFIG;
    const locked = opts.locked || {};                 // { A: ['id'], ... }
    const ctx = A.getCtx(map, cfg);
    const rep = {
      config: cfg, prevPlan: opts.prevPlan || null, history: opts.history,
      wunschVorher: opts.wunschVorher || new Set(A.WUNSCH.map((r) => r.key)),
      qualitaetVorher: opts.qualitaetVorher ?? 0, toleranz: cfg.tausch.qualitaetsToleranz,
    };
    const maxSteps = opts.maxSteps || cfg.tausch.maxSchritte;
    const isLocked = (d, e) => e.pinned || (locked[d] || []).includes(e.id);
    const lockedOk = (p) => DAYS.every((d) => (locked[d] || []).every((id) => p.days[d].some((x) => x.id === id)));
    const ev = (p) => A.evaluateCtx(p, ctx, rep.prevPlan, rep.history);
    const others = (p, d) => ({ others: dayOthers(p.days, d), config: cfg });
    let cur = fillGaps(plan, map, locked, rep);
    let score = ruleScore(ev(cur), rep);
    for (let step = 0; step < maxSteps && score > 0; step++) {
      let best = null;
      const consider = (next) => {
        if (!lockedOk(next)) return;
        const sc = ruleScore(ev(next), rep);
        if (sc < score - cfg.tausch.minGewinn + 1e-9 && (!best || sc < best.sc)) best = { plan: next, sc };
      };
      for (const d of DAYS) {
        cur.days[d].forEach((e, i) => {
          if (isLocked(d, e)) return;
          for (const ex of activeOf(map)) {
            if (ex.id === e.id || !fitsPos(ex, e.pos)) continue;
            const blocked = DAYS.some((d2) => cur.days[d2].some((x) => x.id === ex.id && isLocked(d2, x)));
            if (!blocked) consider(placeExercise(cur, d, i, ex.id, map, locked[d], { config: cfg }));
          }
        });
        // zweite Arme-/Ergänzungsübung, wenn die Zeit reicht
        if (cur.days[d].filter((e) => e.pos === 'arme').length < 2) {
          const used = new Set(planIds(cur));
          for (const ex of activeOf(map)) {
            if (used.has(ex.id) || !fitsPos(ex, 'arme')) continue;
            const next = clonePlan(cur);
            next.days[d] = refitDay([...next.days[d], { id: ex.id, pos: 'arme', saetze: ex.saetze, optional: 'extra' }], map, locked[d], others(next, d));
            if (next.days[d].some((x) => x.id === ex.id)) consider(next);
          }
        }
      }
      if (!best) break;
      cur = best.plan;
      score = best.sc;
    }
    return cur;
  }

  /** Unterschiede zwischen zwei Plänen je Tag: [{ day, from, to }] */
  function planChanges(a, b, skip) {
    const out = [];
    for (const d of DAYS) {
      const ia = (a.days[d] || []).map((e) => e.id), ib = (b.days[d] || []).map((e) => e.id);
      const removed = (a.days[d] || []).filter((e) => !ib.includes(e.id));
      const added = (b.days[d] || []).filter((e) => !ia.includes(e.id));
      for (const r of removed) {
        const k = added.findIndex((x) => x.pos === r.pos);
        const to = k === -1 ? null : added.splice(k, 1)[0].id;
        out.push({ day: d, from: r.id, to });
      }
      for (const x of added) out.push({ day: d, from: null, to: x.id });
    }
    return out.filter((c) => !(skip && c.day === skip.day && (c.from === skip.from || c.to === skip.to)));
  }

  /**
   * Tauschpartner für die Übung an Tag/Index: jede andere aktive Übung, die auf diesen Platz passt.
   * Für jede Option wird der Plan so angepasst, dass die Regeln wieder stimmen und die Gesamtstruktur
   * (Volumen, Dauer, Belastung, Qualität) neu berechnet ist; `changes` nennt die Änderungen an anderen Stellen.
   * Sortiert: gültige zuerst, dann nach funktionaler Ähnlichkeit (Bewegung, Muskeln, Gerät, Belastung), dann wenige Änderungen.
   */
  function swapOptions(plan, day, index, catalog, opts = {}) {
    const map = catMapOf(catalog);
    const cfg = opts.config || CONFIG;
    const ctx = A.getCtx(map, cfg);
    const prevPlan = opts.prevPlan || null, history = opts.history;
    const entry = plan.days[day][index];
    const oldEx = map.get(entry.id);
    const before = A.evaluateCtx(plan, ctx, prevPlan, history);
    const rep = {
      locked: null, config: cfg, prevPlan, history,
      wunschVorher: new Set(A.WUNSCH.map((r) => r.key).filter((k) => before.ok[k])),
      qualitaetVorher: before.qualitaet,
    };
    const out = [];
    for (const ex of activeOf(map)) {
      if (ex.id === entry.id || !fitsPos(ex, entry.pos)) continue;
      let next = placeExercise(plan, day, index, ex.id, map, null, { config: cfg });
      const locked = { [day]: [ex.id] };
      const scoreOf = (p) => ruleScore(A.evaluateCtx(p, ctx, prevPlan, history), { ...rep, toleranz: cfg.tausch.qualitaetsToleranz });
      if (scoreOf(next) > 0) next = repair(next, map, { locked, config: cfg, prevPlan, history, wunschVorher: rep.wunschVorher, qualitaetVorher: before.qualitaet });
      const ev = A.evaluateCtx(next, ctx, prevPlan, history);
      const changes = planChanges(plan, next, { day, from: entry.id, to: ex.id });
      const aehnlich = oldEx ? A.aehnlichkeit(oldEx, ex, cfg) : 0;
      out.push({
        id: ex.id, plan: next, evaluation: ev, minutes: ev.minutes[day], changes,
        aehnlichkeit: aehnlich, gleicheFunktion: !!(oldEx && oldEx.bewegung && oldEx.bewegung === ex.bewegung),
        qualitaet: ev.qualitaet, qualitaetDelta: ev.qualitaet - before.qualitaet,
      });
    }
    return out.sort((a, b) => (a.evaluation.pflichtOk === b.evaluation.pflichtOk ? 0 : a.evaluation.pflichtOk ? -1 : 1)
      || Math.round(b.aehnlichkeit * 10) - Math.round(a.aehnlichkeit * 10) || a.changes.length - b.changes.length || b.qualitaet - a.qualitaet);
  }

  /** Kompatibel zu Version 2: einfacher Austausch gegen eine freie Übung */
  function applySwap(plan, day, index, newId, catalog) { return placeExercise(plan, day, index, newId, catalog); }
  function swapCandidates(plan, day, index, catalog) { return swapOptions(plan, day, index, catalog); }

  const api = {
    DAYS, POSITIONEN, DAUER, PFLICHT: A.PFLICHT, WUNSCH: A.WUNSCH,
    makeRng, slotsOf, fitsPos, hasGroup,
    exerciseSeconds: A.exerciseSeconds, dayMinutes: A.dayMinutes, sortDay: A.sortDay, fitDay,
    evaluate, diagnose: A.diagnose, catalogProblems: A.catalogProblems, machbarkeit,
    generate, applySwap, swapCandidates, swapOptions, placeExercise, repair, planChanges, clonePlan, planIds,
  };
  if (isNode) module.exports = api;
  else root.Generator = api;
})(typeof self !== 'undefined' ? self : this);
