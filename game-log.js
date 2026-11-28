// game-log.js — 공유 홀덤 게임 기록(로그) 애드온
// 원본 게임 파일을 고치지 않고, 게임이 내보내는 window.__SH(G 상태, evalHand, cmpH, describe, FULL)만 읽는다.
//
// 하는 일
//  · 게임이 진행되는 동안 단계마다(개인카드 확정 / 1차 교체 후 / 중간 공개 후 / 최종 공개 후) 상태를 찍어 둔다.
//  · 찍을 때마다 "그 플레이어가 그 시점에 정당하게 알 수 있었던 정보만으로" 승률과 메이드 확률을 모의 대결로 계산한다
//    (게임의 AI·도우미와 같은 방식: 모르는 카드를 무작위로 채워 수백 번 대결).
//  · 방장/AI 대전 화면에서는 모든 카드를 알기 때문에 "지금 쇼다운하면 누가 이기는지"(전지적 시점)도 함께 남긴다.
//  · 상태가 바뀔 때마다(카드 제출·베팅·교체·공개…) 리플레이 프레임을 남겨, 게임 후 테이블을 한 수씩 다시 돌려 볼 수 있다.
//  · 라운드 결과, 칩 흐름, 진행 기록 문장을 모아 localStorage에 저장한다(최근 12게임).
//  · 공정성: 진행 중인 게임의 기록은 잠가 두고, 게임이 끝난 뒤에만 볼 수 있다.
(function () {
  'use strict';
  const KEY = 'sh_gamelog_v1', MAX_GAMES = 12, POLL_MS = 120;
  const STEPS = ['배분', '공유카드 제출', '개인카드 확정', '1차 베팅', '1차 교체', '중간 공개', '2차 베팅', '2차 교체', '최종 공개', '3차 베팅', '결과'];
  const SNAP_STAGES = { 3: '개인카드 확정', 5: '1차 교체 후', 6: '중간 공개 후', 9: '최종 공개 후' };
  const CAT = ['무효패', '조커 페널티', '하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시', '로열 스트레이트 플러시', '파이브 카드', '조커 더블'];
  const THR = [[3, '원페어 이상'], [4, '투페어 이상'], [5, '트리플 이상'], [6, '스트레이트 이상'], [7, '플러시 이상'], [8, '풀하우스 이상']];
  const SYM = { S: '♠', H: '♥', D: '♦', C: '♣' }, RL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  const COLORS = ['var(--me)', 'var(--ai)', '#2a9d6f', '#9b5de5'];
  const range = n => [...Array(n).keys()];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (x, d = 0) => x == null || isNaN(x) ? '–' : (x * 100).toFixed(d) + '%';

  let SH = null, cur = null, lastKey = '', lastLogI = 0, prevStacks = null, viewThr = 4, viewTab = 'replay', viewId = null, lastSig = '', eqCache = {};
  const RP = { i: 0, playing: false, timer: 0, speed: 1, gid: null };
  const jobs = []; let jobT = 0, saveT = 0;

  // ───────── 저장소 ─────────
  function loadAll() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function storeAll(list) {
    for (let tries = 0; tries < MAX_GAMES; tries++) {
      try { localStorage.setItem(KEY, JSON.stringify(list)); return true; }
      catch (e) { const i = list.findIndex(g => !cur || g.id !== cur.id); if (i < 0 || list.length <= 1) return false; list.splice(i, 1); }
    }
    return false;
  }
  function saveNow() {
    saveT = 0; if (!cur) return;
    const list = loadAll().filter(g => g.id !== cur.id);
    list.push(cur); while (list.length > MAX_GAMES) list.shift();
    storeAll(list);
  }
  const saveSoon = () => { if (!saveT) saveT = setTimeout(saveNow, 400); };

  // ───────── 카드·지식 ─────────
  const cid = c => c && c.id >= 0 && !c.hidden ? c.id : -1;
  // p 자리가 정당하게 아는 카드만 모은다 (게임의 knownFor와 같은 규칙)
  function deckBlocks(G, p) {
    if (G.mode === 'guest') return G.dblocks || [];
    if (!G.dmeta || !G.binfo || !G.deck) return [];
    const out = []; let b0 = null;
    for (const c of G.deck) {
      const m = G.dmeta.get(c.id), b = m ? m.b : 0;
      if (!b0 || b0.b !== b) { b0 = { b, n: 0, size: (G.binfo[b] || {}).n, known: [] }; out.push(b0); }
      b0.n++; if (m && (m.seen === 'all' || (Array.isArray(m.seen) && m.seen.includes(p)))) b0.known.push(c);
    }
    out.forEach(x => { x.intact = x.b > 0 && x.n === x.size; });
    return out;
  }
  function knowFor(G, p) {
    const ids = new Set(), add = c => { if (c && c.id >= 0 && !c.hidden) ids.add(c.id); };
    (G.hand[p] || []).forEach(add);
    if (G.rinfo && G.rinfo.discard) add(G.rinfo.discard[p]);
    (G.publicOut || []).forEach(add);
    const commKnown = range(5).map(i => { const e = G.comm[i]; if (!e || !e.card || e.card.hidden || e.card.id < 0) return null; if (e.owner === p || e.revealed) { add(e.card); return e.card; } return null; });
    const opps = G.A.filter(q => q !== p && !G.folded[q]).map(q => (G.hand[q] || []).filter(c => c && c.id >= 0 && !c.hidden && G.pub && G.pub.has(c.id)));
    opps.flat().forEach(add);
    (G.pile || []).forEach(e => { if (e && e.card && (e.seen === 'all' || (Array.isArray(e.seen) && e.seen.includes(p)))) add(e.card); });
    for (const b of deckBlocks(G, p)) if (b.intact) for (const c of b.known) add(c);
    const pk = (G.pile || []).map(e => e && e.card && !e.card.hidden && e.card.id >= 0 && (e.seen === 'all' || (Array.isArray(e.seen) && e.seen.includes(p))) ? e.card : null);
    return { priv: (G.hand[p] || []).slice(), commKnown, opps, pk, pool: SH.FULL.filter(c => !ids.has(c.id)) };
  }
  // 상대 개인카드 추정: 무작위 3장 중 좋은 2장을 고른다고 가정 (게임의 oppPriv와 같음)
  function oppPriv(draw, fixed) {
    if (fixed && fixed.length >= 2) return fixed.slice(0, 2);
    if (fixed && fixed.length === 1) { const x = draw(true), y = draw(true); return [fixed[0], x.r === fixed[0].r || (x.r >= y.r && y.r !== fixed[0].r) ? x : y]; }
    const a = [draw(true), draw(true), draw(true)];
    if (a[0].r === a[1].r) return [a[0], a[1]]; if (a[0].r === a[2].r) return [a[0], a[2]]; if (a[1].r === a[2].r) return [a[1], a[2]];
    a.sort((x, y) => y.r - x.r); return [a[0], a[1]];
  }
  // 모의 대결: 승률 + 내 최종 족보 분포 (교체는 더 없다고 가정)
  function simulate(K, n, rep) {
    const pool = K.pool, N = pool.length, used = new Uint8Array(N), touched = []; let sc = 0; const dist = new Array(CAT.length).fill(0);
    const draw = noJ => {
      for (let t = 0; t < 300; t++) { const k = (Math.random() * N) | 0; if (used[k] || (noJ && pool[k].r === 0)) continue; used[k] = 1; touched.push(k); return pool[k]; }
      for (let k = 0; k < N; k++) if (!used[k] && !(noJ && pool[k].r === 0)) { used[k] = 1; touched.push(k); return pool[k]; }
      return pool[0];
    };
    for (let i = 0; i < n; i++) {
      let mp = K.priv;
      if (rep) { mp = K.priv.slice(); const c = rep.cand.length ? rep.cand[(Math.random() * rep.cand.length) | 0] : null; mp[rep.idx] = c || draw(false); }
      const comm = K.commKnown.map(c => c || draw(false));
      const a = SH.evalHand(mp, comm); dist[a.cat] = (dist[a.cat] || 0) + 1;
      let best = null, ties = 0;
      for (const f of K.opps) { const o = SH.evalHand(oppPriv(draw, f), comm), c = best ? SH.cmpH(o, best) : 1; if (c > 0) { best = o; ties = 1; } else if (c === 0) ties++; }
      const c = best ? SH.cmpH(a, best) : 1; sc += c > 0 ? 1 : c === 0 ? 1 / (ties + 1) : 0;
      for (const k of touched) used[k] = 0; touched.length = 0;
    }
    return { eq: Math.round(sc / n * 1000), dist: dist.map(x => Math.round(x * 1000 / n)) };
  }
  // p에게 남은 "다음 교체" 한 번: 몇 차 교체인지, 더미 위쪽에서 받을 수 있는 카드 후보
  function nextReplace(G, p) {
    if (!G.rinfo || !(G.hand[p] || []).length || (G.hand[p] || []).length !== 2) return null;
    const live = q => !G.folded[q], A = G.A || [];
    let step = 0;
    if (G.stage <= 3) step = 1;
    else if (G.stage === 4) step = G.rinfo.repl && G.rinfo.repl[p] ? 2 : 1;
    else if (G.stage <= 6) step = 2;
    else if (G.stage === 7) step = G.rinfo.repl2 && G.rinfo.repl2[p] ? 0 : 2;
    if (!step) return null;
    const order = (step === 1 ? A : A.slice(1).concat(A.slice(0, 1))).filter(live);
    const done = step === 1 ? (G.rinfo.repl || []) : (G.rinfo.repl2 || []);
    const inStep = (step === 1 && G.stage === 4) || (step === 2 && G.stage === 7);
    // 내 앞에서 아직 안 고른 사람 수만큼 위쪽 카드가 먼저 나갈 수 있다. 1차 교체 전인데 2차를 보는 경우는 1차 인원만큼 더 밀린다.
    let k = 0; for (const q of order) { if (q === p) break; if (!(inStep && done[q])) k++; }
    if (step === 2 && G.stage <= 4) k += A.filter(live).filter(q => !(G.rinfo.repl || [])[q]).length;
    return { step, k };
  }
  // 승률 계산: 지금 패 그대로 + (교체가 남았으면) 유지/1번 교체/2번 교체 중 가장 좋은 선택
  function computeEq(G, p, n) {
    const K = knowFor(G, p), out = { kc: K.commKnown.filter(Boolean).length }, nr = nextReplace(G, p);
    return { K, out, run: () => {
      Object.assign(out, simulate(K, n));
      if (nr) {
        const cand = []; for (let i = 0; i <= nr.k; i++) cand.push(i < K.pk.length ? K.pk[i] : null);
        let best = { eq: out.eq, dist: out.dist, opt: 'keep' };
        for (const idx of [0, 1]) { const r = simulate(K, n, { idx, cand }); if (r.eq > best.eq) best = { ...r, opt: idx }; }
        Object.assign(out, { eqR: best.eq, distR: best.dist, opt: best.opt, step: nr.step });
      }
    } };
  }
  function runJobs() {
    jobT = 0; const t0 = performance.now();
    while (jobs.length && performance.now() - t0 < 40) { const j = jobs.shift(); try { j(); } catch (e) { console.error('[game-log]', e); } }
    if (jobs.length) jobT = setTimeout(runJobs, 0); else saveSoon();
  }
  const queue = f => { jobs.push(f); if (!jobT) jobT = setTimeout(runJobs, 0); };

  // ───────── 기록 ─────────
  const isFull = G => G.mode !== 'guest';
  function startGame(G) {
    if (cur && !cur.over) { cur.quit = true; saveNow(); }
    cur = { v: 1, id: G.gid + '-' + Date.now().toString(36), gid: G.gid, t0: Date.now(), t1: null, mode: G.mode, full: isFull(G), n: G.n, N: G.N,
      names: (G.names || []).slice(), over: false, winner: null, rounds: [], chips: [range(G.n).map(() => G.N)] };
    lastKey = ''; lastLogI = 0; lastSig = ''; eqCache = {}; prevStacks = range(G.n).map(() => G.N);
    if (G.mode === 'guest' && G.stack && G.round > 1) { prevStacks = G.stack.slice(); cur.chips = [G.stack.slice()]; cur.joinedLate = true; }
  }
  function roundRec(G) {
    let r = cur.rounds[cur.rounds.length - 1];
    if (!r || r.r !== G.round) {
      r = { r: G.round, A: (G.A || []).slice(), stack0: (isFull(G) && G.stack0 ? G.stack0 : prevStacks).slice(), snaps: [], res: null, log: [], fr: [] };
      eqCache = {};
      cur.rounds.push(r);
    }
    return r;
  }
  function logText(html) {
    const t = String(html).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    return t.replace(/⟦(\d)⟧/g, (m, d) => '⟦' + d + '⟧');
  }
  function pullLogs(G) {
    const L = G.log || []; let target = cur.rounds[cur.rounds.length - 1];
    for (const l of L) {
      if (!l || l.i <= lastLogI) continue; lastLogI = l.i;
      if (target && target.log.length >= 400) continue;
      if (l.cls === 'round' || !target) target = roundRec(G);
      target.log.push([l.cls || '', logText(l.html), l.only === undefined ? null : l.only]);
    }
  }
  function snapshot(G, st) {
    const r = roundRec(G), full = isFull(G), live = G.A.filter(p => !G.folded[p]);
    if (live.length < 2) return;
    const s = { st, comm: G.comm.map(e => [cid(e.card), e.owner, e.revealed ? 1 : 0]), hands: G.hand.map(h => (h || []).map(cid)), folded: G.folded.slice(),
      pot: (G.commit || []).reduce((a, b) => a + b, 0), v: {}, god: null };
    if (full && G.comm.length >= 5) {
      const comm = G.comm.map(e => e.card), hs = {};
      for (const p of G.A) hs[p] = SH.evalHand(G.hand[p], comm);
      let best = null; for (const p of live) if (!best || SH.cmpH(hs[p], best) > 0) best = hs[p];
      s.god = { cat: G.A.map(p => [p, hs[p].cat, SH.describe(hs[p]).t]), lead: live.filter(p => SH.cmpH(hs[p], best) === 0) };
    }
    r.snaps.push(s);
    const who = full ? live : live.filter(p => p === 0);
    for (const p of who) { const c = computeEq(G, p, full ? 500 : 700); s.v[p] = c.out; queue(c.run); }
  }
  function result(G) {
    const r = roundRec(G), full = isFull(G), sd = G.showdown;
    const won = full && G.won ? G.won.slice() : sd && sd.won ? sd.won.slice() : null;
    const delta = range(G.n).map(p => (G.stack[p] || 0) - (r.stack0[p] || 0));
    const fin = range(G.n).map(() => null);
    if (full && G.comm.length >= 5) { const comm = G.comm.map(e => e.card); for (const p of G.A) { const h = SH.evalHand(G.hand[p], comm); fin[p] = [h.cat, SH.describe(h).t]; } }
    else if (sd && sd.h) { for (const p of sd.L || []) if (sd.h[p]) fin[p] = [sd.h[p].cat, SH.describe(sd.h[p]).t]; }
    r.res = { won, delta, win: range(G.n).map(p => won ? won[p] > 0 : delta[p] > 0), sd: !!sd, L: sd ? (sd.L || []).slice() : [], fin, folded: G.folded.slice(),
      hands: G.hand.map(h => (h || []).map(cid)), comm: G.comm.map(e => [cid(e.card), e.owner]), stack: G.stack.slice(), msg: logText(G.lastMsg || '') };
    prevStacks = G.stack.slice(); cur.chips.push(G.stack.slice()); saveSoon();
  }
  // ───────── 리플레이 프레임: 상태가 바뀔 때마다 한 장씩 ─────────
  const e2 = c => { if (!c) return '--'; if (c.hidden || !(c.id >= 0)) return c.pack === 'A' ? '-a' : c.pack === 'B' ? '-b' : '--'; return c.id.toString(36).padStart(2, '0'); };
  const dec = s => { const o = []; for (let i = 0; i + 1 < (s || '').length; i += 2) { const x = s.substr(i, 2); o.push(x === '-a' ? -1 : x === '-b' ? -2 : x === '--' ? -3 : parseInt(x, 36)); } return o; };
  function captureFrame(G) {
    if (!(G.round > 0) || !cur) return;
    const r = roundRec(G);
    const h = G.hand.map(a => (a || []).map(e2).join('')), c = G.comm.map(e => [e2(e.card), e.owner, e.revealed ? 1 : 0]);
    const p = (G.pile || []).map(e => e2(e && e.card)).join(''), pb = [...(G.pub || [])].filter(x => x >= 0);
    const sig = [G.round, G.stage, h.join(','), JSON.stringify(c), G.stack.join(','), (G.commit || []).join(','), G.folded.join(','), p, (G.say || []).join(','), r.log.length, G.turn].join('|');
    if (sig === lastSig) return; lastSig = sig;
    const fr = { st: G.stage, h, c, s: G.stack.slice(), m: (G.commit || []).slice(), f: G.folded.map(x => x ? 1 : 0).join(''), p, d: G.deck ? G.deck.length : 0,
      y: (G.say || []).slice(), ln: r.log.length, pb, tu: G.turn };
    if (G.stage === 10) { const w = isFull(G) && G.won ? G.won : G.showdown && G.showdown.won; if (w) fr.w = w.slice(); }
    r.fr.push(fr);
    if (G.stage >= 3 && G.stage <= 9) frameEquity(G, fr);
  }
  // 그 순간 각자가 아는 정보로 계산한 승률 (아는 정보가 그대로면 앞 계산을 재사용)
  function frameEquity(G, fr) {
    const full = isFull(G), live = G.A.filter(p => !G.folded[p]); if (live.length < 2) return;
    fr.e = {};
    for (const p of full ? live : live.filter(p => p === 0)) {
      const c = computeEq(G, p, full ? 400 : 600), K = c.K, nr = nextReplace(G, p);
      const key = K.priv.map(cid).join() + '/' + K.commKnown.map(x => x ? x.id : 'x').join() + '/' + K.opps.map(o => o.map(x => x.id).join('.')).join() + '/' + K.pool.length + '/' + live.length
        + '/' + (nr ? nr.step + ':' + nr.k + ':' + K.pk.slice(0, nr.k + 1).map(x => x ? x.id : 'x').join('.') : '-');
      const prev = eqCache[p]; if (prev && prev.key === key) { fr.e[p] = prev.val; continue; }
      eqCache[p] = { key, val: c.out }; fr.e[p] = c.out; queue(c.run);
    }
  }
  function tick() {
    try {
      SH = window.__SH; const G = SH && SH.G;
      if (!G || !G.gid || !Array.isArray(G.hand)) return;
      if (!cur || cur.gid !== G.gid) startGame(G);
      pullLogs(G);
      captureFrame(G);
      if (G.round > 0) {
        const key = G.round + '|' + G.stage;
        if (key !== lastKey) { lastKey = key; roundRec(G); if (SNAP_STAGES[G.stage]) snapshot(G, G.stage); else if (G.stage === 10) result(G); }
      }
      if (G.ui && G.ui.phase === 'over' && !cur.over) {
        cur.over = true; cur.t1 = Date.now(); cur.winner = G.ui.winner === undefined ? null : G.ui.winner; saveSoon(); flagBtn(true);
      }
    } catch (e) { console.error('[game-log]', e); }
  }

  // ───────── 통계 ─────────
  const lbl = (g, p) => p === 0 ? (g.names[0] && g.names[0] !== '당신' ? `당신(${g.names[0]})` : '당신') : (g.names[p] || `자리 ${p + 1}`);
  const aggKey = (g, p) => p === 0 ? '당신' : (g.names[p] || `자리 ${p + 1}`);
  function statsFor(g, p, thr) {
    const o = { played: 0, won: 0, sd: 0, sdWon: 0, fold: 0, madeN: 0, made: 0, eqF: [], eqRF: [], eqL: [], brier: [], net: 0, cats: {}, pmade: [] };
    for (const r of g.rounds) {
      if (!r.res || !r.A.includes(p)) continue;
      const w = r.res.win[p] ? 1 : 0; o.played++; o.won += w;
      if (r.res.sd && r.res.L.includes(p)) { o.sd++; o.sdWon += w; }
      if (r.res.folded[p]) o.fold++;
      const f = r.res.fin[p]; if (f) { o.madeN++; if (f[0] >= thr) o.made++; o.cats[f[0]] = (o.cats[f[0]] || 0) + 1; }
      const vs = r.snaps.filter(s => s.v[p] && s.v[p].eq != null);
      if (vs.length) {
        o.eqF.push(vs[0].v[p].eq / 1000); o.eqRF.push((vs[0].v[p].eqR ?? vs[0].v[p].eq) / 1000); o.eqL.push(vs[vs.length - 1].v[p].eq / 1000);
        const d = vs[0].v[p].dist; if (d) o.pmade.push(d.reduce((t, x, c) => t + (c >= thr ? x : 0), 0) / 1000);
      }
      for (const s of vs) o.brier.push(Math.pow((s.v[p].eqR ?? s.v[p].eq) / 1000 - w, 2));
    }
    const last = g.chips[g.chips.length - 1]; o.net = last ? (last[p] || 0) - (g.chips[0][p] || 0) : 0; o.final = last ? last[p] : null;
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    Object.assign(o, { winR: o.played ? o.won / o.played : null, sdR: o.sd ? o.sdWon / o.sd : null, foldR: o.played ? o.fold / o.played : null,
      madeR: o.madeN ? o.made / o.madeN : null, eqFA: avg(o.eqF), eqRFA: avg(o.eqRF), eqLA: avg(o.eqL), brierA: avg(o.brier), pmadeA: avg(o.pmade) });
    return o;
  }

  // ───────── 화면 ─────────
  const card = id => { if (id == null || id < 0) return '<span class="glc q">?</span>'; const c = SH.FULL[id]; if (!c) return '?';
    if (c.r === 0) return `<span class="glc j">조커${c.pack}</span>`; return `<span class="glc${c.s === 'H' || c.s === 'D' ? ' r' : ''}">${SYM[c.s]}${RL[c.r] || c.r}</span>`; };
  const names = (g, t) => esc(t).replace(/⟦0⟧가/g, '당신이').replace(/⟦0⟧는/g, '당신은').replace(/⟦(\d)⟧/g, (m, d) => esc(+d === 0 ? '당신' : lbl(g, +d)));
  const gameTitle = g => { const d = new Date(g.t0); const ds = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const mode = g.mode === 'ai' ? 'AI 대전' : g.mode === 'online' ? '온라인(방장)' : '온라인(참가)';
    const st = !g.over ? (cur && g.id === cur.id ? '진행 중' : '중단됨') : g.winner != null && g.winner >= 0 ? `승자 ${lbl(g, g.winner)}` : '종료';
    return `${ds} · ${g.n}인 ${mode} · ${g.rounds.length}라운드 · ${st}`; };
  function chipChart(g, mark) {
    const S = g.chips; if (S.length < 2) return '';
    const W = 640, H = 200, pl = 34, pr = 10, pt = 10, pb = 24, maxY = Math.max(1, ...S.flat());
    const x = i => pl + (W - pl - pr) * i / (S.length - 1), y = v => pt + (H - pt - pb) * (1 - v / maxY);
    let h = `<svg class="glchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="라운드별 칩 흐름">`;
    for (const t of [0, .5, 1]) { const v = Math.round(maxY * t); h += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${pl - 4}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; }
    const step = Math.max(1, Math.ceil((S.length - 1) / 10));
    for (let i = 0; i < S.length; i += step) h += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i === 0 ? '시작' : 'R' + i}</text>`;
    if (mark != null) h += `<line x1="${x(mark)}" x2="${x(mark)}" y1="${pt}" y2="${H - pb}" class="mark"/>`;
    for (let p = 0; p < g.n; p++) h += `<polyline fill="none" stroke="${COLORS[p % 4]}" stroke-width="${p === 0 ? 3 : 2}" points="${S.map((r, i) => `${x(i).toFixed(1)},${y(r[p] || 0).toFixed(1)}`).join(' ')}"/>`;
    h += '</svg><div class="gllegend">' + range(g.n).map(p => `<span><i style="background:${COLORS[p % 4]}"></i>${esc(lbl(g, p))}</span>`).join('') + '</div>';
    return h;
  }
  const thrName = () => (THR.find(t => t[0] === viewThr) || THR[1])[1];
  function sumTab(g) {
    const rows = range(g.n).map(p => [p, statsFor(g, p, viewThr)]);
    let h = `<p class="muted">${esc(gameTitle(g))}${g.full ? '' : ' · 참가자 화면 기록이라 다른 사람의 카드와 예측은 쇼다운에서 드러난 것만 있어요.'}</p>`;
    h += '<h3>칩 흐름</h3>' + chipChart(g);
    h += `<h3>플레이어별 성적</h3><div class="glscroll"><table class="gltable"><thead><tr><th>플레이어</th><th>최종 칩</th><th>라운드 승률</th><th>쇼다운 승률</th><th>폴드율</th><th>메이드율<br><small>${esc(thrName())}</small></th><th>예상 메이드<br><small>첫 시점</small></th><th>예측 승률<br><small>첫 시점 평균</small></th><th>교체 고려<br><small>첫 시점 평균</small></th><th>예측 승률<br><small>마지막 시점</small></th><th>운<br><small>실제−예측</small></th><th>예측 오차</th></tr></thead><tbody>`;
    for (const [p, o] of rows) {
      const luck = o.winR != null && o.eqRFA != null ? o.winR - o.eqRFA : null;
      h += `<tr><th style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}</th><td>${o.final ?? '–'} <small class="muted">(${o.net >= 0 ? '+' : ''}${o.net})</small></td>
        <td>${pct(o.winR)} <small class="muted">${o.won}/${o.played}</small></td><td>${pct(o.sdR)} <small class="muted">${o.sdWon}/${o.sd}</small></td><td>${pct(o.foldR)}</td>
        <td>${pct(o.madeR)} <small class="muted">${o.made}/${o.madeN}</small></td><td>${pct(o.pmadeA)}</td><td>${pct(o.eqFA)}</td><td>${pct(o.eqRFA)}</td><td>${pct(o.eqLA)}</td>
        <td class="${luck > .02 ? 'up' : luck < -.02 ? 'down' : ''}">${luck == null ? '–' : (luck >= 0 ? '+' : '') + (luck * 100).toFixed(0) + '%p'}</td><td>${o.brierA == null ? '–' : o.brierA.toFixed(3)}</td></tr>`;
    }
    h += '</tbody></table></div>';
    const cats = [...new Set(rows.flatMap(([, o]) => Object.keys(o.cats).map(Number)))].sort((a, b) => b - a);
    if (cats.length) {
      h += `<h3>라운드 끝 족보 분포</h3><div class="glscroll"><table class="gltable"><thead><tr><th>족보</th>${rows.map(([p]) => `<th>${esc(lbl(g, p))}</th>`).join('')}</tr></thead><tbody>`;
      for (const c of cats) h += `<tr><th>${CAT[c] || c}</th>${rows.map(([, o]) => `<td>${o.cats[c] || 0}</td>`).join('')}</tr>`;
      h += '</tbody></table></div>';
    }
    return h + glossary();
  }
  function roundsTab(g) {
    if (!g.rounds.length) return '<p class="muted">기록된 라운드가 없어요.</p>';
    return g.rounds.map(r => {
      const res = r.res, A = r.A;
      const head = res ? A.map(p => `${esc(lbl(g, p))} <b class="${res.delta[p] > 0 ? 'up' : res.delta[p] < 0 ? 'down' : ''}">${res.delta[p] > 0 ? '+' : ''}${res.delta[p]}</b>`).join(' · ') : '결과 없음';
      let h = `<details class="bh-round"><summary>라운드 ${r.r}<small>${head}${res ? (res.sd ? ' · 쇼다운' : ' · 폴드로 끝남') : ''}</small></summary>`;
      if (r.snaps.length) {
        h += `<div class="glscroll"><table class="gltable glr"><thead><tr><th></th>${r.snaps.map(s => `<th>${SNAP_STAGES[s.st] || '단계 ' + s.st}<br><small class="muted">팟 ${s.pot}</small></th>`).join('')}<th>결과</th></tr></thead><tbody>`;
        h += `<tr><th>공유카드</th>${r.snaps.map(s => `<td>${s.comm.map(e => `<span class="${e[2] ? '' : 'hid'}">${card(e[0])}</span>`).join('')}</td>`).join('')}<td>${res ? res.comm.map(e => card(e[0])).join('') : ''}</td></tr>`;
        for (const p of A) {
          h += `<tr><th style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}</th>`;
          for (const s of r.snaps) {
            if (s.folded[p]) { h += '<td class="muted">폴드</td>'; continue; }
            const v = s.v[p], gd = s.god && s.god.cat.find(x => x[0] === p), lead = s.god && s.god.lead.includes(p);
            const made = v && v.dist ? v.dist.reduce((t, x, c) => t + (c >= viewThr ? x : 0), 0) / 1000 : null;
            h += `<td><div>${(s.hands[p] || []).map(card).join('')}</div>${v && v.eq != null ? `<div>예측 승률 <b>${pct(v.eq / 1000)}</b>${v.eqR != null ? ` <small>· 교체 고려 ${pct(v.eqR / 1000)}</small>` : ''}</div><div class="muted">메이드 ${pct(made)} · 아는 공유 ${v.kc}/5</div>` : v ? '<div class="muted">계산 중…</div>' : ''}${gd ? `<div class="${lead ? 'lead' : 'muted'}">${lead ? '★ ' : ''}${esc(gd[2])}</div>` : ''}</td>`;
          }
          if (res) { const f = res.fin[p]; h += `<td><div>${(res.hands[p] || []).map(card).join('')}</div>${f ? `<div>${esc(f[1])}</div>` : ''}<div class="${res.win[p] ? 'up' : 'muted'}">${res.folded[p] ? '폴드' : res.win[p] ? '승리' : '패배'}${res.won && res.won[p] ? ` +${res.won[p]}` : ''}</div></td>`; }
          else h += '<td></td>';
          h += '</tr>';
        }
        h += '</tbody></table></div><p class="hint muted">예측 승률·메이드: 그 플레이어가 그때 알 수 있던 카드만으로 계산 (교체 없이 지금 패로 끝까지 간다고 가정). 교체 고려: 다음 교체에서 유지/1번/2번 교체 중 가장 좋은 선택을 했을 때. ★: 모든 카드를 아는 시점에서 지금 쇼다운하면 이기는 사람.</p>';
      } else h += '<p class="muted">이 라운드는 단계별 기록이 없어요 (첫 베팅 전에 끝났거나 중간에 참가함).</p>';
      if (res && res.msg) h += `<p>${names(g, res.msg)}</p>`;
      if (r.log.length) h += `<details><summary>진행 기록 ${r.log.length}줄</summary><ul class="hist">${r.log.map(l => `<li class="${esc(l[0])}">${names(g, l[1])}${l[2] != null ? ` <small class="muted">(${esc(lbl(g, l[2]))}만 봄)</small>` : ''}</li>`).join('')}</ul></details>`;
      return h + '</details>';
    }).join('');
  }
  function aggregate(thr) {
    const games = loadAll().filter(g => g.over || !cur || g.id !== cur.id), agg = {};
    for (const g of games) for (let p = 0; p < g.n; p++) {
      const k = aggKey(g, p), o = statsFor(g, p, thr), a = agg[k] || (agg[k] = { games: 0, gw: 0, played: 0, won: 0, sd: 0, sdWon: 0, fold: 0, madeN: 0, made: 0, eq: [], eqR: [], brier: [], net: 0 });
      a.games++; if (g.over && g.winner === p) a.gw++;
      a.played += o.played; a.won += o.won; a.sd += o.sd; a.sdWon += o.sdWon; a.fold += o.fold; a.madeN += o.madeN; a.made += o.made; a.net += o.net;
      a.eq.push(...o.eqF); a.eqR.push(...o.eqRF); a.brier.push(...o.brier);
    }
    return { games, agg };
  }
  function allTab() {
    const { games, agg } = aggregate(viewThr);
    const ks = Object.keys(agg).sort((a, b) => a === '당신' ? -1 : b === '당신' ? 1 : a.localeCompare(b));
    if (!ks.length) return '<p class="muted">끝난 게임 기록이 아직 없어요.</p>';
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    let h = `<p class="muted">이 브라우저에 저장된 게임 ${games.length}개를 이름별로 합친 장기 성적이에요. (최근 ${MAX_GAMES}게임까지 저장)</p>
      <div class="glscroll"><table class="gltable"><thead><tr><th>플레이어</th><th>게임</th><th>최종 우승</th><th>라운드 승률</th><th>쇼다운 승률</th><th>폴드율</th><th>메이드율<br><small>${esc(thrName())}</small></th><th>평균 예측 승률</th><th>교체 고려</th><th>운<br><small>실제−예측</small></th><th>예측 오차</th><th>라운드당 칩</th></tr></thead><tbody>`;
    for (const k of ks) {
      const a = agg[k], wr = a.played ? a.won / a.played : null, eq = avg(a.eq), eqR = avg(a.eqR), luck = wr != null && eqR != null ? wr - eqR : null;
      h += `<tr><th>${esc(k)}</th><td>${a.games}</td><td>${a.gw}</td><td>${pct(wr)} <small class="muted">${a.won}/${a.played}</small></td><td>${pct(a.sd ? a.sdWon / a.sd : null)}</td><td>${pct(a.played ? a.fold / a.played : null)}</td>
        <td>${pct(a.madeN ? a.made / a.madeN : null)}</td><td>${pct(eq)}</td><td>${pct(eqR)}</td><td class="${luck > .02 ? 'up' : luck < -.02 ? 'down' : ''}">${luck == null ? '–' : (luck >= 0 ? '+' : '') + (luck * 100).toFixed(0) + '%p'}</td>
        <td>${avg(a.brier) == null ? '–' : avg(a.brier).toFixed(3)}</td><td>${a.played ? (a.net / a.played >= 0 ? '+' : '') + (a.net / a.played).toFixed(2) : '–'}</td></tr>`;
    }
    return h + '</tbody></table></div>' + glossary();
  }
  function glossary() {
    return `<details class="glgloss"><summary>지표 설명</summary><dl class="kv">
      <dt>라운드 승률</dt><dd>참여한 라운드 중 팟을 (일부라도) 가져간 비율</dd>
      <dt>쇼다운 승률</dt><dd>끝까지 가서 패를 깐 라운드 중 이긴 비율</dd>
      <dt>메이드율</dt><dd>라운드가 끝났을 때 그 사람의 개인카드 + 공유카드 5장이 고른 족보(${esc(thrName())}) 이상이었던 비율. 폴드한 판도 마지막 개인카드로 계산 (방장·AI 대전 화면에서만 전부 계산 가능)</dd>
      <dt>예상 메이드</dt><dd>개인카드를 확정한 직후, 그 사람이 아는 카드만으로 계산한 "고른 족보 이상이 될 확률"의 평균</dd>
      <dt>예측 승률</dt><dd>그 시점에 그 사람이 정당하게 알 수 있던 정보(내 카드, 내가 낸·공개된 공유카드, 공개 폐기 카드, 추적 가능한 더미 카드)만으로 모의 대결 500번을 돌린 승률. 게임의 AI·도우미와 같은 방식</dd>
      <dt>교체 고려 예측</dt><dd>다음 교체 한 번에서 유지 / 1번 카드 교체 / 2번 카드 교체 중 가장 좋은 선택을 했을 때의 승률. 교체용 더미는 선입선출이라, 받을 수 있는 위쪽 카드 중 그 사람이 아는 카드는 그대로, 모르는 카드는 무작위로 넣어 계산. 교체가 끝난 뒤에는 예측 승률과 같음</dd>
      <dt>운 (실제−예측)</dt><dd>실제 라운드 승률에서 첫 시점 '교체 고려' 예측 승률 평균을 뺀 값. +면 기대보다 많이 이김(운이 좋았거나 베팅을 잘함), −면 그 반대</dd>
      <dt>예측 오차</dt><dd>브라이어 점수: 각 시점 예측 승률(교체 고려)과 실제 결과(이김 1, 짐 0) 차이의 제곱 평균. 낮을수록 예측이 정확. 아무것도 모를 때(50%)가 0.25</dd>
      <dt>★ 현재 앞섬</dt><dd>모든 카드를 아는 시점(게임 후)에서 봤을 때, 그 단계에서 바로 쇼다운했다면 이기는 사람</dd>
    </dl></details>`;
  }
  // ───────── 리플레이 ─────────
  const flat = g => { const F = []; g.rounds.forEach((r, ri) => (r.fr || []).forEach((f, fi) => F.push([ri, fi]))); return F; };
  function bigCard(id, o = {}) {
    const cls = ['rc'];
    if (o.sm) cls.push('sm'); if (o.hid) cls.push('hid');
    if (id == null || id < 0) { cls.push('back', id === -1 ? 'a' : id === -2 ? 'b' : 'u'); return `<span class="${cls.join(' ')}" title="모르는 카드"></span>`; }
    const c = SH.FULL[id]; if (!c) return '';
    if (c.pack === 'B') cls.push('b');
    if (c.r === 0) { cls.push('jk'); return `<span class="${cls.join(' ')}" title="조커 ${c.pack}팩"><b>JK</b><i>${c.pack}</i></span>`; }
    if (c.s === 'H' || c.s === 'D') cls.push('red');
    return `<span class="${cls.join(' ')}" title="${c.pack}팩"><b>${RL[c.r] || c.r}</b><i>${SYM[c.s]}</i>${o.pub ? '<em>공개</em>' : ''}</span>`;
  }
  function replayShell(g) {
    const F = flat(g);
    if (!F.length) return '<p class="muted">이 기록에는 리플레이 정보가 없어요 (리플레이 기능을 넣기 전에 저장된 게임).</p>';
    if (RP.gid !== g.id) { RP.gid = g.id; RP.i = 0; }
    RP.i = Math.max(0, Math.min(F.length - 1, RP.i));
    return `<div class="rpctl">
      <button type="button" data-rp="rprev" title="이전 라운드">⏮</button><button type="button" data-rp="prev" title="한 수 뒤로 (←)">◀</button>
      <button type="button" data-rp="play" class="primary" id="rpPlay">${RP.playing ? '⏸ 멈춤' : '▶ 재생'}</button>
      <button type="button" data-rp="next" title="한 수 앞으로 (→)">▶</button><button type="button" data-rp="rnext" title="다음 라운드">⏭</button>
      <select id="rpSpeed" aria-label="재생 속도">${[.5, 1, 2, 4].map(v => `<option value="${v}"${v === RP.speed ? ' selected' : ''}>${v}배속</option>`).join('')}</select>
      <input type="range" id="rpSlider" min="0" max="${F.length - 1}" value="${RP.i}" aria-label="리플레이 위치"><span id="rpPos" class="muted"></span></div>
      <div id="rpView"></div>`;
  }
  function frameView(g) {
    const F = flat(g), [ri, fi] = F[RP.i], r = g.rounds[ri], fr = r.fr[fi];
    const H = fr.h.map(dec), C = fr.c.map(x => [dec(x[0])[0], x[1], x[2]]), folded = p => fr.f[p] === '1', inA = p => r.A.includes(p);
    const live = r.A.filter(p => !folded(p));
    let E = null; for (let k = fi; k >= 0; k--) if (r.fr[k].e) { E = r.fr[k].e; break; }
    if (fr.st < 3) E = null;
    // 전지적 시점: 지금 쇼다운하면
    let god = null;
    if (fr.st >= 3 && C.length >= 5 && C.every(x => x[0] >= 0)) {
      const comm = C.map(x => SH.FULL[x[0]]), hs = {};
      for (const p of r.A) if (H[p] && H[p].length && H[p].every(id => id >= 0)) hs[p] = SH.evalHand(H[p].map(id => SH.FULL[id]), comm);
      const cand = live.filter(p => hs[p]);
      if (cand.length === live.length) { let best = null; for (const p of cand) if (!best || SH.cmpH(hs[p], best) > 0) best = hs[p]; god = { hs, lead: cand.filter(p => SH.cmpH(hs[p], best) === 0) }; }
      else god = { hs, lead: [] };
    }
    const pot = fr.m.reduce((a, b) => a + b, 0);
    const seat = p => {
      if (!inA(p)) return `<div class="rpseat out" style="--pc:${COLORS[p % 4]}"><div class="rpname"><b>${esc(lbl(g, p))}</b></div><div class="muted">${(fr.s[p] || 0) === 0 ? '탈락' : '이번 라운드 불참'}</div></div>`;
      const hs = god && god.hs[p], lead = god && god.lead.includes(p) && !folded(p);
      return `<div class="rpseat${folded(p) ? ' fold' : ''}${fr.tu === p ? ' turn' : ''}" style="--pc:${COLORS[p % 4]}">
        <div class="rpname"><b>${esc(lbl(g, p))}</b><span>칩 ${fr.s[p]}</span>${fr.m[p] ? `<span>이번 판 ${fr.m[p]}</span>` : ''}</div>
        <div class="rpcards">${(H[p] || []).map(id => bigCard(id, { pub: fr.pb && fr.pb.includes(id) })).join('') || '<span class="muted">카드 없음</span>'}</div>
        <div class="rpsay">${folded(p) ? '폴드' : esc(fr.y[p] || '')}${fr.w && fr.w[p] ? ` <b class="up">+${fr.w[p]}</b>` : ''}</div>
        ${hs ? `<div class="rphand${lead ? ' lead' : ''}">${lead ? '★ ' : ''}${esc(SH.describe(hs).t)}</div>` : ''}</div>`;
    };
    const slot = k => { const x = C[k]; if (!x) return `<div class="rpslot"><span class="rpl">제${k + 1}</span><span class="rc empty"></span><span class="rpo">&nbsp;</span></div>`;
      return `<div class="rpslot"><span class="rpl">제${k + 1}</span>${bigCard(x[0], { hid: !x[2] })}<span class="rpo">${x[1] < 0 ? '딜러' : esc(lbl(g, x[1]))}${x[2] ? '' : ' · 비공개'}</span></div>`; };
    const pile = dec(fr.p);
    let t = `<div class="rpgrid"><div class="rptable">
      <div class="rpsteps">${STEPS.map((s2, k) => `<span class="${k === fr.st ? 'on' : k < fr.st ? 'done' : ''}">${s2}</span>`).join('')}</div>
      <div class="rpseats">${range(g.n).map(seat).join('')}</div>
      <div class="rpmid"><div class="rppot">라운드 ${r.r} · 팟 <b>${pot}</b>칩</div><div class="rpcomm">${range(5).map(slot).join('')}</div></div>
      <div class="rppile"><div><b>교체용 더미</b> ${pile.length}장 <small>(왼쪽이 맨 위 — 다음 교체 때 왼쪽부터 나감)</small></div><div class="rppcards">${pile.map(id => bigCard(id, { sm: 1 })).join('') || '<span class="muted">비어 있음</span>'}</div>
        <div class="rpdeck">일반 더미 <b>${fr.d}</b>장 · <span class="rpleg"><i class="a"></i>A팩 <i class="b"></i>B팩 · 점선 = 아직 비공개인 공유카드 · 「공개」 = 모두가 아는 개인카드</span></div></div>
    </div><div class="rppanel">`;
    // 통계 패널
    t += `<div class="rpbox"><div class="rpbh">각자 예측한 승률 <small class="muted">그 사람이 그때 알던 정보만으로</small></div>`;
    if (!E) t += `<p class="muted">${fr.st < 3 ? '개인카드를 확정하면(1차 베팅부터) 계산해요.' : '이 순간은 계산 기록이 없어요.'}</p>`;
    else for (const p of r.A) {
      const v = E[p];
      if (folded(p)) { t += `<div class="rprow"><span style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}</span><span class="muted">폴드</span></div>`; continue; }
      if (!v) { t += `<div class="rprow"><span style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}</span><span class="muted">${g.full ? '–' : '모름 (상대 시점)'}</span></div>`; continue; }
      const eq = v.eq != null ? v.eq / 1000 : null, made = v.dist ? v.dist.reduce((a, x, c) => a + (c >= viewThr ? x : 0), 0) / 1000 : null;
      t += `<div class="rprow"><span style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}</span><b>${eq == null ? '계산 중' : pct(eq)}</b></div>
        <div class="rpbar"><i style="width:${(eq || 0) * 100}%;background:${COLORS[p % 4]}"></i></div>
        <div class="rpsub muted">메이드(${esc(thrName())}) ${pct(made)} · 공평한 몫 ${pct(1 / Math.max(2, live.length))}</div>`;
      if (v.eqR != null) {
        const madeR = v.distR ? v.distR.reduce((a, x, c) => a + (c >= viewThr ? x : 0), 0) / 1000 : null, oc = v.opt === 'keep' ? null : (H[p] || [])[v.opt];
        t += `<div class="rpsub">↳ ${v.step}차 교체 고려 <b>${pct(v.eqR / 1000)}</b> · ${v.opt === 'keep' ? '유지가 최선' : `${card(oc)} 교체가 최선`} · 메이드 ${pct(madeR)}</div>`;
      }
    }
    t += '</div>';
    if (god) t += `<div class="rpbox"><div class="rpbh">지금 쇼다운하면 <small class="muted">모든 카드를 아는 시점</small></div>${god.lead.length ? `<p><b class="lead">★ ${god.lead.map(p => esc(lbl(g, p))).join(' · ')}</b> 승리${god.lead.length > 1 ? ' (분배)' : ''}</p>` : '<p class="muted">계산할 수 없어요.</p>'}
      ${r.A.filter(p => god.hs[p]).sort((a, b) => SH.cmpH(god.hs[b], god.hs[a])).map(p => `<div class="rprow"><span style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}${folded(p) ? ' (폴드)' : ''}</span><span>${esc(SH.describe(god.hs[p]).t)}</span></div>`).join('')}</div>`;
    if (fr.st === 10 && r.res) t += `<div class="rpbox"><div class="rpbh">라운드 결과</div><p>${names(g, r.res.msg)}</p>${r.A.map(p => `<div class="rprow"><span style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}</span><b class="${r.res.delta[p] > 0 ? 'up' : r.res.delta[p] < 0 ? 'down' : ''}">${r.res.delta[p] > 0 ? '+' : ''}${r.res.delta[p]}</b></div>`).join('')}</div>`;
    t += longBox(g, ri, fr.st === 10);
    t += `<div class="rpbox"><div class="rpbh">칩 흐름</div>${chipChart(g, ri + (fr.st === 10 ? 1 : .5))}</div>`;
    const prevLn = fi > 0 ? r.fr[fi - 1].ln : 0;
    t += `<div class="rpbox"><div class="rpbh">진행 기록</div><ul class="rplog" id="rpLog">${r.log.slice(0, fr.ln).map((l, k) => `<li class="${k >= prevLn ? 'now' : ''} ${esc(l[0])}">${names(g, l[1])}${l[2] != null ? ` <small class="muted">(${esc(lbl(g, l[2]))}만 봄)</small>` : ''}</li>`).join('')}</ul></div>`;
    t += '</div></div>';
    return t;
  }
  // 장기 성적: 이 게임에서 지금까지 + 저장된 모든 게임 누적 (이름별)
  function longBox(g, ri, ended) {
    if (!RP.agg || RP.aggThr !== viewThr) { RP.agg = aggregate(viewThr).agg; RP.aggThr = viewThr; }
    const upto = ri + (ended ? 1 : 0), sign = x => (x >= 0 ? '+' : '') + x;
    let t = `<div class="rpbox"><div class="rpbh">장기 성적 <small class="muted">이 게임 지금까지 · 저장된 게임 누적</small></div>`;
    for (let p = 0; p < g.n; p++) {
      let pl = 0, w = 0; for (const r of g.rounds.slice(0, upto)) if (r.res && r.A.includes(p)) { pl++; if (r.res.win[p]) w++; }
      const net = (g.chips[Math.min(upto, g.chips.length - 1)] || [])[p] - (g.chips[0] || [])[p];
      const a = RP.agg[aggKey(g, p)], avg = x => x.length ? x.reduce((m, y) => m + y, 0) / x.length : null;
      const wr = a && a.played ? a.won / a.played : null, eqR = a ? avg(a.eqR) : null, luck = wr != null && eqR != null ? wr - eqR : null;
      t += `<div class="rprow"><span style="color:${COLORS[p % 4]}">${esc(lbl(g, p))}</span><span>이 게임 ${w}/${pl}승 · ${sign(isNaN(net) ? 0 : net)}칩</span></div>`;
      t += a && a.played ? `<div class="rpsub muted">누적 ${a.games}게임 ${a.played}라운드 · 승률 ${pct(wr)} · 운 ${luck == null ? '–' : sign(Math.round(luck * 100)) + '%p'} · 라운드당 ${sign(+(a.net / a.played).toFixed(2))}칩</div>`
        : '<div class="rpsub muted">누적 기록 없음</div>';
    }
    return t + '</div>';
  }
  function updateReplay(g) {
    const v = document.getElementById('rpView'); if (!v) { stopPlay(); return; }
    const F = flat(g); RP.i = Math.max(0, Math.min(F.length - 1, RP.i));
    v.innerHTML = frameView(g);
    const sl = document.getElementById('rpSlider'); if (sl && +sl.value !== RP.i) sl.value = RP.i;
    const pos = document.getElementById('rpPos'); if (pos) { const [ri] = F[RP.i]; pos.textContent = `${RP.i + 1} / ${F.length} · 라운드 ${g.rounds[ri].r}/${g.rounds.length}`; }
    const pb = document.getElementById('rpPlay'); if (pb) pb.textContent = RP.playing ? '⏸ 멈춤' : '▶ 재생';
    const lg = document.getElementById('rpLog'); if (lg) lg.scrollTop = lg.scrollHeight;
  }
  function stopPlay() { RP.playing = false; clearInterval(RP.timer); RP.timer = 0; const pb = document.getElementById('rpPlay'); if (pb) pb.textContent = '▶ 재생'; }
  function startPlay(g) {
    stopPlay(); const F = flat(g); if (RP.i >= F.length - 1) RP.i = 0;
    RP.playing = true;
    RP.timer = setInterval(() => { if (RP.i >= flat(g).length - 1) { stopPlay(); return; } RP.i++; updateReplay(g); }, 900 / RP.speed);
    updateReplay(g);
  }
  function jumpRound(g, d) {
    const F = flat(g), ri = F[RP.i][0];
    if (d < 0 && F[RP.i][1] > 0) { RP.i = F.findIndex(x => x[0] === ri); return; }
    const k = F.findIndex(x => x[0] === ri + d); if (k >= 0) RP.i = k; else RP.i = d > 0 ? F.length - 1 : 0;
  }
  function stepReplay(g, a) {
    if (a === 'play') { RP.playing ? stopPlay() : startPlay(g); return; }
    if (a === 'prev') RP.i--; else if (a === 'next') RP.i++; else if (a === 'rprev') jumpRound(g, -1); else if (a === 'rnext') jumpRound(g, 1);
    updateReplay(g);
  }
  function bindReplay(g) {
    const body = document.getElementById('glBody');
    body.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => stepReplay(g, b.dataset.rp));
    const sl = document.getElementById('rpSlider'); if (sl) sl.oninput = () => { RP.i = +sl.value; updateReplay(g); };
    const sp = document.getElementById('rpSpeed'); if (sp) sp.onchange = () => { RP.speed = +sp.value; if (RP.playing) startPlay(g); };
    RP.cur = g; RP.agg = null; updateReplay(g);
  }

  function render() {
    const body = document.getElementById('glBody'); if (!body) return;
    const games = loadAll(); if (cur && !games.some(g => g.id === cur.id)) games.push(cur);
    games.sort((a, b) => b.t0 - a.t0);
    if (!viewId || !games.some(g => g.id === viewId)) viewId = (games.find(g => g.over || !cur || g.id !== cur.id) || games[0] || {}).id || null;
    const g0 = games.find(g => g.id === viewId); const g = g0 && cur && g0.id === cur.id ? cur : g0;
    let h = `<h2>게임 로그</h2><div class="glbar"><select id="glSel" aria-label="게임 고르기">${games.map(x => `<option value="${esc(x.id)}"${x.id === viewId ? ' selected' : ''}>${esc(gameTitle(x))}</option>`).join('') || '<option>기록 없음</option>'}</select>
      <label>메이드 기준 <select id="glThr">${THR.map(([v, t]) => `<option value="${v}"${v === viewThr ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <div class="modes gltabs" role="tablist">${[['replay', '리플레이'], ['sum', '이 게임 요약'], ['rounds', '라운드별'], ['all', '장기 통계']].map(([k, t]) => `<button type="button" data-gltab="${k}" class="${viewTab === k ? 'on' : ''}" role="tab" aria-selected="${viewTab === k}">${t}</button>`).join('')}</div>`;
    if (viewTab === 'all') h += allTab();
    else if (!g) h += '<p class="muted">아직 기록된 게임이 없어요. 게임을 시작하면 자동으로 기록돼요.</p>';
    else if (cur && g.id === cur.id && !g.over) h += `<p class="gllock">이 게임은 아직 진행 중이에요 (${g.rounds.length}라운드째). 공정성을 위해 <b>게임이 끝나면</b> 카드와 승률 기록을 볼 수 있어요.<br><span class="muted">지난 게임은 위에서 골라서 지금도 볼 수 있어요.</span></p>`;
    else h += viewTab === 'replay' ? replayShell(g) : viewTab === 'sum' ? sumTab(g) : roundsTab(g);
    if (viewTab !== 'replay' || !g || RP.gid !== g.id) stopPlay();
    body.innerHTML = h;
    if (viewTab === 'replay' && g && document.getElementById('rpView')) bindReplay(g);
    const sel = document.getElementById('glSel'); if (sel) sel.onchange = () => { viewId = sel.value; render(); };
    const thr = document.getElementById('glThr'); if (thr) thr.onchange = () => { viewThr = +thr.value; render(); };
    body.querySelectorAll('[data-gltab]').forEach(b => b.onclick = () => { viewTab = b.dataset.gltab; render(); });
    const ex = document.getElementById('glExport'), del = document.getElementById('glDel');
    if (ex) ex.disabled = !g || (cur && g.id === cur.id && !g.over);
    if (del) del.disabled = !g || (cur && g.id === cur.id);
  }
  function exportGame() {
    const g = loadAll().find(x => x.id === viewId) || (cur && cur.id === viewId ? cur : null); if (!g) return;
    const blob = new Blob([JSON.stringify(g, null, 1)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `shared-holdem-${new Date(g.t0).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function deleteGame() {
    if (!viewId || (cur && viewId === cur.id)) return;
    if (!confirm('이 게임 기록을 지울까요? 되돌릴 수 없어요.')) return;
    storeAll(loadAll().filter(g => g.id !== viewId)); viewId = null; render();
  }
  function flagBtn(on) { const b = document.getElementById('glBtn'); if (b) b.classList.toggle('primary', !!on); }

  function mount() {
    const css = document.createElement('style');
    css.textContent = `
#glDlg{max-width:1240px}
.rpctl{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px}
.rpctl button{padding:6px 10px}
.rpctl select{font:inherit;padding:5px 6px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg)}
.rpctl input[type=range]{flex:1;min-width:140px;accent-color:var(--brass)}
.rpctl #rpPos{font-size:12px;white-space:nowrap}
.rpgrid{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:12px;align-items:start}
@media (max-width:860px){.rpgrid{grid-template-columns:minmax(0,1fr)}}
.rptable{background:radial-gradient(ellipse at center,var(--felt) 0%,var(--felt-deep) 100%);color:var(--felt-fg);border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.rpsteps{display:flex;gap:3px;flex-wrap:wrap;font-size:11px}
.rpsteps span{padding:1px 7px;border-radius:99px;background:rgba(255,255,255,.08);color:var(--felt-muted)}
.rpsteps span.done{color:var(--felt-fg)}
.rpsteps span.on{background:var(--brass);color:var(--brass-fg);font-weight:700}
.rpseats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px}
.rpseat{border:1px solid rgba(255,255,255,.14);border-left:4px solid var(--pc);border-radius:10px;padding:6px 8px;background:rgba(0,0,0,.18);display:flex;flex-direction:column;gap:4px;min-width:0}
.rpseat.turn{box-shadow:0 0 0 2px var(--sel)}
.rpseat.fold .rpcards,.rpseat.out{opacity:.45}
.rpname{display:flex;gap:8px;flex-wrap:wrap;align-items:baseline;font-size:12.5px}
.rpname span{color:var(--felt-muted);font-size:11.5px}
.rpcards{display:flex;gap:3px;flex-wrap:wrap;padding-bottom:4px}
.rpsay{font-size:12px;min-height:16px;color:var(--felt-muted)}
.rphand{font-size:12px;color:var(--felt-fg)}
.rptable .lead,.rphand.lead{color:var(--sel);font-weight:700}
.rpmid{display:flex;flex-direction:column;align-items:center;gap:6px;padding:6px 0}
.rppot{font-size:13px}
.rpcomm{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
.rpslot{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:10.5px;color:var(--felt-muted);min-width:48px}
.rppile{border-top:1px solid rgba(255,255,255,.12);padding-top:8px;font-size:12px;display:flex;flex-direction:column;gap:5px}
.rppile small{color:var(--felt-muted)}
.rppcards{display:flex;gap:2px;flex-wrap:wrap}
.rpdeck{color:var(--felt-muted);font-size:11.5px}
.rpleg i{display:inline-block;width:14px;height:4px;border-radius:2px;margin:0 3px 2px 6px;vertical-align:middle}
.rpleg i.a{background:var(--packA)}.rpleg i.b{background:var(--packB)}
.rc{position:relative;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;width:40px;height:56px;border-radius:6px;background:#fbfbf8;color:#1b2420;border:1px solid #c9cfc9;border-top:5px solid var(--packA);line-height:1;flex:none;box-shadow:0 1px 2px rgba(0,0,0,.25)}
.rc b{font-size:16px;font-weight:800}.rc i{font-style:normal;font-size:15px}
.rc.b{border-top-color:var(--packB)}
.rc.red{color:#c0392b}
.rc.jk{color:#9a6b00}.rc.jk b{font-size:13px}.rc.jk i{font-size:11px}
.rc.hid{outline:2px dashed var(--sel);outline-offset:1px}
.rc em{position:absolute;bottom:-7px;left:50%;transform:translateX(-50%);font-style:normal;font-size:9px;background:var(--brass);color:var(--brass-fg);padding:0 3px;border-radius:4px;white-space:nowrap}
.rc.sm{width:26px;height:36px;border-top-width:3px;border-radius:4px}.rc.sm b{font-size:11px}.rc.sm i{font-size:10px}
.rc.back{background:repeating-linear-gradient(45deg,#6b7a72 0 4px,#56645d 4px 8px);border-top-color:#888}
.rc.back.a{background:repeating-linear-gradient(45deg,var(--packA) 0 4px,#244a85 4px 8px)}
.rc.back.b{background:repeating-linear-gradient(45deg,var(--packB) 0 4px,#7f2620 4px 8px)}
.rc.empty{background:transparent;border:1px dashed rgba(255,255,255,.3);box-shadow:none}
.rppanel{display:flex;flex-direction:column;gap:10px;min-width:0}
.rpbox{border:1px solid var(--line);border-radius:10px;padding:8px 10px;font-size:13px}
.rpbox p{margin:4px 0}
.rpbh{font-weight:700;margin-bottom:6px}.rpbh small{font-weight:400}
.rprow{display:flex;justify-content:space-between;gap:8px;margin-top:4px}
.rpbar{height:7px;border-radius:4px;background:rgba(127,127,127,.2);overflow:hidden;margin:2px 0}
.rpbar i{display:block;height:100%;transition:width .25s}
.rpsub{font-size:11.5px}
.rplog{max-height:200px;overflow:auto;font-size:12px;list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:2px}
.rplog li.now{background:color-mix(in srgb,var(--sel) 28%,transparent);border-radius:4px}
.glchart line.mark{stroke:var(--brass);stroke-width:2;stroke-dasharray:4 3}
#glDlg .rules{max-height:80vh}
.glbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:4px 0 10px}
.glbar select{font:inherit;padding:6px 8px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);max-width:100%}
.glbar label{display:flex;gap:6px;align-items:center;font-size:13px}
.gltabs{margin-bottom:8px}
.glscroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
.gltable{border-collapse:collapse;font-size:12.5px;width:100%;min-width:560px}
.gltable th,.gltable td{border-bottom:1px solid var(--line);padding:5px 6px;text-align:left;vertical-align:top}
.gltable thead th{font-size:11.5px;color:var(--muted);font-weight:500}
.gltable small{font-size:10.5px}
.glr td{min-width:120px}
.glc{display:inline-block;font-weight:700;margin-right:3px;padding:0 3px;border:1px solid var(--line);border-radius:4px;background:var(--bg);font-size:12px;white-space:nowrap}
.glc.r{color:#c0392b}.glc.j{color:var(--brass)}.glc.q{color:var(--muted)}
.hid .glc{opacity:.55;border-style:dashed}
.up{color:#2a9d6f;font-weight:700}.down{color:var(--danger);font-weight:700}
.lead{color:var(--brass);font-weight:700}
.glchart{width:100%;height:auto;display:block}
.glchart line.grid{stroke:var(--line);stroke-width:1}
.glchart text{fill:var(--muted);font-size:11px}
.gllegend{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin:4px 0 8px}
.gllegend i{display:inline-block;width:12px;height:3px;border-radius:2px;margin-right:5px;vertical-align:middle}
.gllock{padding:14px;border:1px dashed var(--line);border-radius:10px}
.glgloss{margin-top:14px;font-size:13px}.glgloss summary{cursor:pointer;font-weight:700}
.glgloss .kv{margin-top:8px}
#glDlg .foot{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
@media (max-width:600px){#glDlg{width:calc(100% - 16px)}}`;
    document.head.appendChild(css);
    const dlg = document.createElement('dialog'); dlg.id = 'glDlg';
    dlg.innerHTML = `<div class="rules" id="glBody"></div><div class="foot"><button type="button" id="glExport">기록 파일로 저장</button><button type="button" id="glDel" class="danger">이 기록 삭제</button><button class="primary" type="button" id="glClose">닫기</button></div>`;
    document.body.appendChild(dlg);
    document.getElementById('glClose').onclick = () => dlg.close();
    dlg.addEventListener('close', stopPlay);
    dlg.addEventListener('keydown', e => {
      if (viewTab !== 'replay' || !RP.cur || !document.getElementById('rpView')) return;
      if (e.target && /^(SELECT|INPUT)$/.test(e.target.tagName) && e.target.id !== 'rpSlider') return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepReplay(RP.cur, 'prev'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepReplay(RP.cur, 'next'); }
      else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); stepReplay(RP.cur, 'play'); }
    });
    document.getElementById('glExport').onclick = exportGame;
    document.getElementById('glDel').onclick = deleteGame;
    const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'glBtn'; btn.textContent = '게임 로그';
    btn.onclick = () => { if (cur && cur.over) { viewId = cur.id; viewTab = 'replay'; } flagBtn(false); render(); dlg.showModal(); };
    const hb = document.querySelector('.hbtns'), rb = document.getElementById('rulesBtn');
    if (hb) hb.insertBefore(btn, rb && rb.parentNode === hb ? rb : null);
  }

  function init() {
    if (!window.__SH || !window.__SH.evalHand || !window.__SH.FULL) return; // 게임 구조가 바뀌면 조용히 빠진다
    SH = window.__SH; mount(); setInterval(tick, POLL_MS);
    window.addEventListener('pagehide', () => { if (cur) saveNow(); });
    window.__SH_LOG = { get cur() { return cur; }, loadAll, statsFor, render };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
