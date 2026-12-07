/*
 * Plan-Generator: verteilt die Übungen aus dem Katalog auf die Tage A, B, C.
 * Läuft im Browser (window.Generator) und in Node (require) für die Unit-Tests.
 *
 * Ein Plan: { createdAt, days: { A: [Eintrag], B: [...], C: [...] } }
 * Eintrag:  { id, pos, saetze, optional?: 'extra' | 'finisher', pinned?: true }
 */
(function (root) {
  'use strict';

  const DAYS = ['A', 'B', 'C'];

  /** Aufbau eines Tages, in dieser Reihenfolge */
  const POSITIONEN = [
    { key: 'beine', label: 'Beine', slots: ['beine'] },
    { key: 'brust', label: 'Brust', slots: ['brust', 'brust-oben'] },
    { key: 'vertikal', label: 'Rücken vertikal', slots: ['vertikal'] },
    { key: 'horizontal', label: 'Rücken horizontal', slots: ['horizontal'] },
    { key: 'seitheben', label: 'Seitheben', slots: ['seitheben'] },
    { key: 'arme', label: 'Arme / Ergänzung', slots: ['arme', 'ergaenzung'] },
    { key: 'finisher', label: 'Finisher', slots: ['finisher'] },
  ];
  const POS_INDEX = Object.fromEntries(POSITIONEN.map((p, i) => [p.key, i]));

  const DAUER = {
    arbeitSek: 45,        // Arbeitszeit pro Satz
    wechselSek: 90,       // Wechsel / Aufwärmen pro Übung
    minMin: 50,           // Zielbereich pro Tag (Minuten)
    maxMin: 70,
    zielMin: 60,
  };

  /** IDs, auf die sich Regeln beziehen */
  const REGEL_IDS = {
    beinePflicht: ['kniebeugen', 'rumaenisches_kh', 'beinpresse'],
    schulterdruecken: ['schulterdruecken_kh', 'schultermaschine'],
  };
  const NAMEN_BEINE = 'Kniebeugen, Rumänisches Kreuzheben und Beinpresse';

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
  const slotsOf = (ex) => (Array.isArray(ex.slot) ? ex.slot : String(ex.slot || '').split(/\s*[,|]\s*/)).filter(Boolean);
  const fitsPos = (ex, posKey) => {
    const pos = POSITIONEN[POS_INDEX[posKey]];
    return !!pos && slotsOf(ex).some((s) => pos.slots.includes(s));
  };
  const hasGroup = (ex, name) => String(ex.gruppe || '').toLowerCase().split('/').map((s) => s.trim()).includes(name.toLowerCase());
  const catMapOf = (catalog) => (catalog instanceof Map ? catalog : new Map(catalog.map((e) => [e.id, e])));
  const activeOf = (catalog) => [...catMapOf(catalog).values()].filter((e) => e.aktiv !== false);
  const clonePlan = (plan) => ({ ...plan, days: Object.fromEntries(DAYS.map((d) => [d, (plan.days[d] || []).map((e) => ({ ...e }))])) });
  const planIds = (plan) => DAYS.flatMap((d) => (plan.days[d] || []).map((e) => e.id));

  /* ---------- Dauer ---------- */
  /** Sekunden für eine Übung: Sätze × (Arbeit + Pause) + Wechsel */
  function exerciseSeconds(ex, saetze) {
    const n = (saetze ?? ex.saetze) + (ex.negativSaetze || 0);
    const arbeit = ex.arbeitSek || (ex.messung === 'sek' ? (ex.wdhMax || 60) : DAUER.arbeitSek);
    const pause = ex.pauseSek ?? 120;
    return n * (arbeit + pause) + DAUER.wechselSek;
  }
  function dayMinutes(entries, catalog) {
    const map = catMapOf(catalog);
    return entries.reduce((sum, e) => {
      const ex = map.get(e.id);
      return sum + (ex ? exerciseSeconds(ex, e.saetze) : 0);
    }, 0) / 60;
  }

  /* ---------- Reihenfolge: Grund vor Isolation, Finisher (Core) am Ende ---------- */
  function sortDay(entries, catalog) {
    const map = catMapOf(catalog);
    const rank = (e) => {
      const ex = map.get(e.id) || {};
      if (e.pos === 'finisher') return 2;
      return ex.typ === 'grund' ? 0 : 1;
    };
    return entries
      .map((e, i) => ({ e, i }))
      .sort((a, b) => rank(a.e) - rank(b.e) || POS_INDEX[a.e.pos] - POS_INDEX[b.e.pos] || a.i - b.i)
      .map((x) => x.e);
  }

  /** Tag kürzen, wenn er zu lang ist: 4 Sätze → 3, dann Finisher, dann Zusatzübung weglassen */
  function fitDay(entries, catalog, keepIds) {
    const map = catMapOf(catalog);
    const keep = new Set(keepIds || []);
    let list = entries.map((e) => ({ ...e }));
    let guard = 0;
    while (dayMinutes(list, map) > DAUER.maxMin && guard++ < 50) {
      const reducible = list.filter((e) => e.saetze > 3);
      if (reducible.length) {
        reducible.sort((a, b) => b.saetze - a.saetze);
        reducible[0].saetze = 3;
        continue;
      }
      const fin = list.findIndex((e) => e.optional === 'finisher' && !keep.has(e.id));
      if (fin !== -1) { list.splice(fin, 1); continue; }
      const extra = list.findIndex((e) => e.optional === 'extra' && !keep.has(e.id));
      if (extra !== -1) { list.splice(extra, 1); continue; }
      break;
    }
    return sortDay(list, map);
  }

  /* ---------- Regeln ---------- */
  const PFLICHT = [
    { key: 'beine', text: `${NAMEN_BEINE} je genau 1× pro Woche` },
    { key: 'seitheben', text: 'Jeden Tag eine Seitheben-Variante' },
    { key: 'schraegbank', text: 'Schrägbankdrücken mindestens 1× pro Woche' },
    { key: 'bizeps', text: 'Mindestens 1× Bizeps pro Woche' },
    { key: 'trizeps', text: 'Mindestens 1× Trizeps pro Woche (Dips zählen)' },
    { key: 'doppelt', text: 'Keine Übung zweimal pro Woche' },
    { key: 'dauer', text: `Jeder Tag ${DAUER.minMin}–${DAUER.maxMin} Minuten` },
  ];
  /* Wunschregeln. Bei Konflikten werden sie in dieser Reihenfolge zuerst gelockert:
     die erste Regel hat das kleinste Gewicht. */
  const WUNSCH = [
    { key: 'hinten', text: 'Mindestens 1× hintere Schulter', gewicht: 10 },
    { key: 'schulterdruecken', text: 'Mindestens 1× Schulterdrücken oder Schultermaschine', gewicht: 20 },
    { key: 'core', text: 'Mindestens 2× Core pro Woche', gewicht: 40 },
    { key: 'abwechslung', text: 'Abwechslung: mindestens die Hälfte der austauschbaren Übungen neu', gewicht: 80 },
  ];
  const AUSTAUSCHBAR = ['brust', 'vertikal', 'horizontal', 'arme', 'finisher'];

  function evaluate(plan, catalog, prevPlan) {
    const map = catMapOf(catalog);
    const all = DAYS.flatMap((d) => (plan.days[d] || []).map((e) => ({ ...e, day: d, ex: map.get(e.id) || { id: e.id } })));
    const count = (pred) => all.filter(pred).length;
    const minutes = Object.fromEntries(DAYS.map((d) => [d, dayMinutes(plan.days[d] || [], map)]));
    const ids = all.map((x) => x.id);

    const activeLegs = REGEL_IDS.beinePflicht.filter((id) => map.has(id) && map.get(id).aktiv !== false);
    let neu = 0, austauschbar = 0;
    if (prevPlan) {
      const prevIds = new Set(planIds(prevPlan));
      for (const x of all) if (AUSTAUSCHBAR.includes(x.pos)) { austauschbar++; if (!prevIds.has(x.id)) neu++; }
    }
    const ok = {
      beine: activeLegs.every((id) => ids.filter((x) => x === id).length === 1),
      seitheben: DAYS.every((d) => (plan.days[d] || []).some((e) => fitsPos(map.get(e.id) || {}, 'seitheben'))),
      schraegbank: all.some((x) => slotsOf(x.ex).includes('brust-oben')),
      bizeps: all.some((x) => hasGroup(x.ex, 'Bizeps')),
      trizeps: all.some((x) => hasGroup(x.ex, 'Trizeps')),
      doppelt: new Set(ids).size === ids.length,
      dauer: DAYS.every((d) => minutes[d] >= DAUER.minMin - 1e-9 && minutes[d] <= DAUER.maxMin + 1e-9),
      hinten: all.some((x) => hasGroup(x.ex, 'hintere Schulter')),
      schulterdruecken: all.some((x) => REGEL_IDS.schulterdruecken.includes(x.id)),
      core: count((x) => hasGroup(x.ex, 'Core')) >= 2,
      abwechslung: !prevPlan || austauschbar === 0 || neu / austauschbar >= 0.5,
    };
    const pflichtFehler = PFLICHT.filter((r) => !ok[r.key]);
    const wunschFehler = WUNSCH.filter((r) => !ok[r.key]);
    const abweichung = DAYS.reduce((s, d) => s + Math.abs(minutes[d] - DAUER.zielMin), 0);
    const score = pflichtFehler.length * 1000 + wunschFehler.reduce((s, r) => s + r.gewicht, 0) + abweichung / 10;
    return { ok, pflichtFehler, wunschFehler, pflichtOk: pflichtFehler.length === 0, minutes, score, neu, austauschbar };
  }

  /* ---------- Generieren ---------- */
  /** Bedarf für die Arme/Ergänzung-Plätze: was in der Woche noch fehlt */
  const BEDARF = [
    (ex) => hasGroup(ex, 'Bizeps'),
    (ex) => hasGroup(ex, 'Trizeps'),
    (ex) => hasGroup(ex, 'hintere Schulter'),
    (ex) => REGEL_IDS.schulterdruecken.includes(ex.id),
  ];
  function weightedPick(cands, prevIds, rng, bonus) {
    if (!cands.length) return null;
    // Abwechslung bevorzugen (×3), fehlende Muskelgruppen bevorzugen (×4)
    const w = cands.map((c) => (prevIds.has(c.id) ? 1 : 3) * (bonus && bonus(c) ? 4 : 1));
    let r = rng() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < cands.length; i++) { r -= w[i]; if (r < 0) return cands[i]; }
    return cands[cands.length - 1];
  }
  function shuffled(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  function buildAttempt(active, pinnedPlan, prevIds, rng) {
    const map = new Map(active.map((e) => [e.id, e]));
    const days = Object.fromEntries(DAYS.map((d) => [d, (pinnedPlan[d] || []).map((e) => ({ ...e }))]));
    const used = new Set(DAYS.flatMap((d) => days[d].map((e) => e.id)));
    const chosen = () => DAYS.flatMap((x) => days[x]).map((e) => map.get(e.id)).filter(Boolean);
    const offenerBedarf = () => { const c = chosen(); return BEDARF.filter((f) => !c.some(f)); };

    const pick = (posKey) => {
      let cands = active.filter((ex) => !used.has(ex.id) && fitsPos(ex, posKey));
      if (posKey === 'beine') {
        const pflicht = cands.filter((ex) => REGEL_IDS.beinePflicht.includes(ex.id));
        if (pflicht.length) cands = pflicht;
      }
      let bonus = null;
      if (posKey === 'arme') {
        const offen = offenerBedarf();
        bonus = (ex) => offen.some((f) => f(ex));
      } else if (posKey === 'finisher') {
        const core = chosen().filter((ex) => hasGroup(ex, 'Core')).length;
        if (core < 2) bonus = (ex) => hasGroup(ex, 'Core');
      }
      const ex = weightedPick(cands, prevIds, rng, bonus);
      if (ex) used.add(ex.id);
      return ex;
    };

    // 1.–7. je Tag ein Platz pro Position (Finisher nur, wenn die Zeit reicht → fitDay)
    for (const pos of POSITIONEN) {
      for (const d of shuffled(DAYS, rng)) {
        if (days[d].some((e) => e.pos === pos.key)) continue;
        const ex = pick(pos.key);
        if (!ex) continue;
        const entry = { id: ex.id, pos: pos.key, saetze: ex.saetze };
        if (pos.key === 'finisher') entry.optional = 'finisher';
        days[d].push(entry);
      }
    }
    for (const d of DAYS) days[d] = fitDay(days[d], active);

    // Fehlt noch Bizeps/Trizeps/hintere Schulter/Schulterdrücken: zweite Arme-/Ergänzungsübung,
    // bevorzugt an einem Tag, der ohnehin keinen Finisher mehr hat
    let guard = 0;
    while (offenerBedarf().length && guard++ < 3) {
      if (rng() < 0.25) break;
      const order = shuffled(DAYS, rng).sort((a, b) =>
        (days[a].some((e) => e.pos === 'finisher') ? 1 : 0) - (days[b].some((e) => e.pos === 'finisher') ? 1 : 0) ||
        dayMinutes(days[a], map) - dayMinutes(days[b], map));
      const d = order.find((x) => days[x].filter((e) => e.pos === 'arme').length < 2);
      if (!d) break;
      const offen = offenerBedarf();
      const cands = active.filter((ex) => !used.has(ex.id) && fitsPos(ex, 'arme') && offen.some((f) => f(ex)));
      const ex = weightedPick(cands, prevIds, rng);
      if (!ex) break;
      used.add(ex.id);
      days[d] = fitDay([...days[d], { id: ex.id, pos: 'arme', saetze: ex.saetze, optional: 'extra' }], active);
    }
    return { days };
  }

  /**
   * Erzeugt einen neuen Plan. Angepinnte Übungen aus `pinnedFrom` bleiben an ihrem Tag.
   * Bis zu maxAttempts zufällige Versuche; der erste Plan, der alle Pflicht- und Wunschregeln
   * erfüllt, wird genommen. Sonst der beste gefundene (Pflichtregeln zuerst, dann Wunschregeln,
   * dann Nähe zu 60 min); evaluation.pflichtFehler / wunschFehler nennen, was fehlt.
   */
  function generate(catalog, opts = {}) {
    const rng = opts.rng || Math.random;
    const maxAttempts = opts.maxAttempts || 500;
    const map = catMapOf(catalog);
    const active = activeOf(map);
    const prevPlan = opts.prevPlan || null;
    const prevIds = new Set(prevPlan ? planIds(prevPlan) : []);
    const pinnedPlan = {};
    for (const d of DAYS) {
      pinnedPlan[d] = ((opts.pinnedFrom && opts.pinnedFrom.days[d]) || [])
        .filter((e) => e.pinned && map.has(e.id))
        .map((e) => ({ ...e, saetze: map.get(e.id).saetze }));
    }
    let best = null;
    let attempts = 0;
    for (; attempts < maxAttempts; attempts++) {
      const plan = buildAttempt(active, pinnedPlan, prevIds, rng);
      const ev = evaluate(plan, map, prevPlan);
      if (!best || ev.score < best.evaluation.score) best = { plan, evaluation: ev };
      if (ev.pflichtOk && !ev.wunschFehler.length) break; // erster Plan, der alle Regeln erfüllt
    }
    best.plan.createdAt = Date.now();
    best.attempts = Math.min(attempts + 1, maxAttempts);
    return best;
  }

  /* ---------- Tauschen ---------- */
  /** Sätze auf Katalogwert zurücksetzen und Tag neu einpassen */
  function refitDay(entries, map, keepIds) {
    return fitDay(entries.map((e) => ({ ...e, saetze: map.has(e.id) ? map.get(e.id).saetze : e.saetze })), map, keepIds);
  }

  /**
   * Setzt newId an Tag/Index. Steht newId schon an anderer Stelle im Plan,
   * bekommt diese Stelle die bisherige Übung (direkter Tausch), sonst wird sie frei.
   */
  function placeExercise(plan, day, index, newId, catalog, keepIds) {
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
    for (const d of changed) next.days[d] = refitDay(next.days[d].filter(Boolean), map, d === day ? [newId, ...(keepIds || [])] : keepIds);
    return next;
  }

  /** Bewertung für die Reparatur: Pflichtregeln und die Wunschregeln, die vorher erfüllt waren */
  function ruleScore(ev, wunschVorher) {
    return ev.pflichtFehler.length * 1000 + ev.wunschFehler.filter((r) => wunschVorher.has(r.key)).reduce((s, r) => s + r.gewicht, 0);
  }
  const devOf = (ev) => DAYS.reduce((s, d) => s + Math.abs(ev.minutes[d] - DAUER.zielMin), 0);

  /** Fehlende Pflichtplätze (Beine … Arme/Ergänzung) eines Tages mit der besten freien Übung füllen */
  function fillGaps(plan, map, lockedKeys) {
    let cur = plan;
    for (const d of DAYS) {
      for (const pos of POSITIONEN) {
        if (pos.key === 'finisher' || cur.days[d].some((e) => e.pos === pos.key)) continue;
        const used = new Set(planIds(cur));
        let best = null;
        for (const ex of activeOf(map)) {
          if (used.has(ex.id) || !fitsPos(ex, pos.key)) continue;
          const next = clonePlan(cur);
          next.days[d] = refitDay([...next.days[d], { id: ex.id, pos: pos.key, saetze: ex.saetze }], map, lockedKeys[d]);
          const sc = evaluate(next, map).score;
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
   * Schrittweise die jeweils beste Einzeländerung (Ersetzen oder Tauschen zwischen Tagen).
   */
  function repair(plan, catalog, opts = {}) {
    const map = catMapOf(catalog);
    const locked = opts.locked || {};                 // { A: ['id'], ... }
    const wunschVorher = opts.wunschVorher || new Set(WUNSCH.map((r) => r.key));
    const maxSteps = opts.maxSteps || 4;
    const isLocked = (d, e) => e.pinned || (locked[d] || []).includes(e.id);
    const lockedOk = (p) => DAYS.every((d) => (locked[d] || []).every((id) => p.days[d].some((x) => x.id === id)));
    let cur = fillGaps(plan, map, locked);
    let ev = evaluate(cur, map);
    let score = ruleScore(ev, wunschVorher);
    for (let step = 0; step < maxSteps && score > 0; step++) {
      let best = null;
      const consider = (next) => {
        if (!lockedOk(next)) return;
        const e2 = evaluate(next, map);
        const sc = ruleScore(e2, wunschVorher);
        // nur Schritte, die eine Regel reparieren; bei Gleichstand näher an 60 min
        if (sc < score && (!best || sc < best.sc || (sc === best.sc && devOf(e2) < best.dev))) best = { plan: next, sc, dev: devOf(e2) };
      };
      for (const d of DAYS) {
        cur.days[d].forEach((e, i) => {
          if (isLocked(d, e)) return;
          for (const ex of activeOf(map)) {
            if (ex.id === e.id || !fitsPos(ex, e.pos)) continue;
            const blocked = DAYS.some((d2) => cur.days[d2].some((x) => x.id === ex.id && isLocked(d2, x)));
            if (!blocked) consider(placeExercise(cur, d, i, ex.id, map, locked[d]));
          }
        });
        // zweite Arme-/Ergänzungsübung, wenn die Zeit reicht
        if (cur.days[d].filter((e) => e.pos === 'arme').length < 2) {
          const used = new Set(planIds(cur));
          for (const ex of activeOf(map)) {
            if (used.has(ex.id) || !fitsPos(ex, 'arme')) continue;
            const next = clonePlan(cur);
            next.days[d] = refitDay([...next.days[d], { id: ex.id, pos: 'arme', saetze: ex.saetze, optional: 'extra' }], map, locked[d]);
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
   * Alle Übungen derselben Kategorie (gleicher Slot) als Tauschpartner.
   * Für jede Option wird der Plan so angepasst, dass die Regeln wieder stimmen;
   * `changes` nennt die dafür nötigen Änderungen an anderen Stellen.
   */
  function swapOptions(plan, day, index, catalog) {
    const map = catMapOf(catalog);
    const entry = plan.days[day][index];
    const before = evaluate(plan, map);
    const wunschVorher = new Set(WUNSCH.map((r) => r.key).filter((k) => before.ok[k]));
    const out = [];
    for (const ex of activeOf(map)) {
      if (ex.id === entry.id || !fitsPos(ex, entry.pos)) continue;
      let next = placeExercise(plan, day, index, ex.id, map);
      const locked = { [day]: [ex.id] };
      if (ruleScore(evaluate(next, map), wunschVorher) > 0) next = repair(next, map, { locked, wunschVorher });
      const ev = evaluate(next, map);
      const changes = planChanges(plan, next, { day, from: entry.id, to: ex.id });
      out.push({ id: ex.id, plan: next, evaluation: ev, minutes: ev.minutes[day], changes });
    }
    // gültige zuerst, dann mit wenigen Änderungen
    return out.sort((a, b) => (a.evaluation.pflichtOk === b.evaluation.pflichtOk ? 0 : a.evaluation.pflichtOk ? -1 : 1) || a.changes.length - b.changes.length);
  }

  /** Kompatibel zu Version 2: einfacher Austausch gegen eine freie Übung */
  function applySwap(plan, day, index, newId, catalog) { return placeExercise(plan, day, index, newId, catalog); }
  function swapCandidates(plan, day, index, catalog) { return swapOptions(plan, day, index, catalog); }

  const api = {
    DAYS, POSITIONEN, DAUER, REGEL_IDS, PFLICHT, WUNSCH,
    makeRng, slotsOf, fitsPos, hasGroup, exerciseSeconds, dayMinutes, sortDay, fitDay,
    evaluate, generate, applySwap, swapCandidates, swapOptions, placeExercise, repair, planChanges, clonePlan, planIds,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Generator = api;
})(typeof self !== 'undefined' ? self : this);
