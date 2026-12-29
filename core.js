// 경로 찾기, 열차 고르기, 실시간 위치 보정. 화면과 분리된 순수 계산만 둡니다.
(function (g) {
  const { LINES, SEQ, EDGE, TT, HOLIDAYS } = g.DATA;
  const adj = {};      // adj[line][station] = {next: min}
  const linesAt = {};  // station -> Set(line)
  const loop = SEQ.find(s => s[0] === '2')[1].slice(0, -1);
  const mins = (l, a, b) => EDGE[`${l}|${a}|${b}`] ?? EDGE[`${l}|${b}|${a}`] ?? LINES[l][4];
  for (const [l, st, one] of SEQ) {
    adj[l] ||= {};
    st.forEach((s, i) => {
      (linesAt[s] ||= new Set()).add(l); adj[l][s] ||= {};
      if (i) { const p = st[i - 1]; adj[l][p][s] = mins(l, p, s); if (!one) adj[l][s][p] = mins(l, p, s); }
    });
  }
  const STATIONS = Object.keys(linesAt).sort((a, b) => a.localeCompare(b, 'ko'));

  // 노선 안에서 a→b 경로. updn은 2호선 순환 방향(0 내선, 1 외선)에만 씁니다.
  function linePath(l, a, b, updn) {
    if (!adj[l]?.[a] || !adj[l][b]) return null;
    if (l === '2' && updn != null) {
      const n = loop.length, d = updn === 0 ? 1 : -1, r = [a]; let i = loop.indexOf(a);
      while (loop[i] !== b) { i = (i + d + n) % n; r.push(loop[i]); }
      return r;
    }
    const prev = { [a]: null }, q = [a];
    while (q.length) { const x = q.shift(); if (x === b) break; for (const y in adj[l][x]) if (!(y in prev)) { prev[y] = x; q.push(y); } }
    if (!(b in prev)) return null;
    const r = []; for (let x = b; x; x = prev[x]) r.unshift(x);
    return r;
  }
  const pathMin = (l, p) => p.slice(1).reduce((s, x, i) => s + (adj[l][p[i]][x] ?? LINES[l][4]), 0);

  // 다익스트라: 승차 시간 + 환승(도보 + 평균 대기 4분 + 번거로움 5분)
  function findRoute(from, to, walk) {
    if (from === to || !linesAt[from] || !linesAt[to]) return null;
    const best = {}, prev = {}, open = [];
    const push = (k, d, p) => { if (d < (best[k] ?? 1e9)) { best[k] = d; prev[k] = p; open.push([d, k]); } };
    for (const l of linesAt[from]) push(`${l}|${from}`, 0, null);
    let end = null;
    while (open.length) {
      let m = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[m][0]) m = i;
      const [d, k] = open.splice(m, 1)[0]; if (d > best[k]) continue;
      const [l, s] = k.split('|'); if (s === to) { end = k; break; }
      for (const n in adj[l][s]) push(`${l}|${n}`, d + adj[l][s][n], k);
      for (const o of linesAt[s]) if (o !== l) push(`${o}|${s}`, d + walk + 4 + 5, k);
    }
    if (!end) return null;
    const chain = []; for (let k = end; k; k = prev[k]) chain.unshift(k.split('|'));
    const legs = [];
    for (const [l, s] of chain) { const c = legs.at(-1); if (c && c.line === l) c.path.push(s); else legs.push({ line: l, path: [s] }); }
    return legs.filter(x => x.path.length > 1).map(x => {
      const o = { ...x, from: x.path[0], to: x.path.at(-1), min: pathMin(x.line, x.path) };
      if (x.line === '2') { const n = loop.length; o.updn = loop[(loop.indexOf(x.path[0]) + 1) % n] === x.path[1] ? 0 : 1; }
      return o;
    });
  }

  // 한국 시각 기준 운행일. 새벽 3시 전은 전날 운행으로 봅니다.
  function clock(ms = Date.now()) {
    const k = new Date(ms + 9 * 3600e3); let min = k.getUTCHours() * 60 + k.getUTCMinutes() + k.getUTCSeconds() / 60 + k.getUTCMilliseconds() / 6e4, day = k;
    if (min < 180) { min += 1440; day = new Date(k - 864e5); }
    const iso = day.toISOString().slice(0, 10), w = day.getUTCDay();
    return { min, iso, holiday: w === 0 || w === 6 || HOLIDAYS.includes(iso) };
  }
  const hhmm = m => { m = Math.floor(m + 1e-6) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

  // API 역 이름 → 앱 역 이름
  const ALIAS = { '서울': '서울역', '이수': '총신대입구', '당고개': '불암산', '신길온천': '능길', '뚝섬유원지': '자양', '4·19민주묘지': '4.19민주묘지', '응암순환': '응암', '대모산': '대모산입구' };
  function norm(n, l) {
    n = String(n || '').replace(/\(.*$/, '').trim(); n = ALIAS[n] || n;
    if (l === 'K' && (n === '신촌' || n === '양평')) n += '(경의중앙)';
    return n;
  }
  const kst = s => { const t = Date.parse(String(s).replace(' ', 'T') + '+09:00'); return isNaN(t) ? null : t; };

  // 응답에 같은 열차가 여러 번 들어오면 가장 최근 위치만 씁니다
  function latest(rows) {
    const m = new Map();
    for (const r of rows || []) { const k = r.subwayId + r.trainNo, o = m.get(k); if (!o || r.recptnDt >= o.recptnDt) m.set(k, r); }
    return [...m.values()];
  }

  // 위치·도착 응답을 leg.from 도착 예정(분)으로 바꿉니다.
  function liveTrains(leg, feed, nowMs) {
    if (!feed) return [];
    const now = clock(nowMs).min, L = leg.line, id = LINES[L][2], byNo = new Map();
    const serves = (at, dest, updn) => {
      const p = linePath(L, at, dest, updn); if (!p) return null;
      const i = p.indexOf(leg.from), j = p.indexOf(leg.to, i + 1); return i >= 0 && j > i ? p.slice(0, i + 1) : null;
    };
    const left = new Map(); // 이미 이 역을 떠난 열차
    for (const r of latest(feed.position)) {
      if (r.subwayId !== id || r.directAt === '7') continue;
      if (L !== '2') { const at0 = leg.path.indexOf(norm(r.statnNm, L)); if (at0 > 0 || (at0 === 0 && r.trainSttus === '2')) left.set(r.trainNo, kst(r.recptnDt)); }
      const at = norm(r.statnNm, L), dest = norm(r.statnTnm, L), updn = +r.updnLine;
      if (L === '2' && updn !== leg.updn) continue;
      const p = serves(at, L === '2' && !adj['2'][dest] ? '성수' : dest, L === '2' ? updn : null); if (!p) continue;
      const ts = kst(r.recptnDt); if (!ts || nowMs - ts > 15 * 6e4) continue;
      let eta = pathMin(L, p);
      if (r.trainSttus === '3' ) eta += 1.2; else if (r.trainSttus === '0') eta += .3; else if (r.trainSttus === '2' && p.length > 1) eta -= .2;
      if (p.length === 1 && r.trainSttus === '2') continue; // 이미 출발
      eta -= (nowMs - ts) / 6e4; if (eta < -1.5) continue;
      byNo.set(r.trainNo, { no: r.trainNo, eta: now + Math.max(0, eta), dest, at, ts, stops: p.length - 1, express: r.directAt === '1' });
    }
    for (const r of feed.arrival || []) {
      if (r.subwayId !== id) continue;
      const dest = norm(r.bstatnNm, L), at = norm(r.arvlMsg3, L);
      if (L === '2' ? (r.updnLine === '내선' ? 0 : 1) !== leg.updn : !serves(leg.from, dest)) continue;
      const ts = kst(r.recptnDt); if (!ts || nowMs - ts > 10 * 6e4) continue;
      if (left.get(r.btrainNo) >= ts) continue;
      const age = (nowMs - ts) / 6e4, sec = +r.barvlDt, cur = byNo.get(r.btrainNo); let eta;
      // 위치 정보가 더 최근이고 이 역에 더 가까우면 도착 정보로 덮어쓰지 않습니다
      const back = L === '2' ? null : linePath(L, at, leg.from);
      if (cur && cur.ts > ts && (!back || back.length - 1 > cur.stops)) continue;
      if (sec > 0) eta = sec / 60 - age; else if (r.arvlCd === '0' || r.arvlCd === '1') eta = -age; else if (r.arvlCd === '2') { byNo.delete(r.btrainNo); continue; }
      else if (['3', '4', '5'].includes(r.arvlCd)) eta = 1.8 - age; else continue;
      if (eta < -1.2) { byNo.delete(r.btrainNo); continue; }
      byNo.set(r.btrainNo, { ...cur, no: r.btrainNo, eta: now + Math.max(0, eta), dest, at: at || cur?.at, express: r.btrainSttus === '급행' });
    }
    return [...byNo.values()].sort((a, b) => a.eta - b.eta);
  }

  // 이미 leg.from을 떠난 열차가 leg.to에 닿을 예상 시각
  function ridingTrains(leg, feed, nowMs) {
    const now = clock(nowMs).min, L = leg.line, out = [];
    for (const r of latest(feed?.position)) {
      if (r.subwayId !== LINES[L][2] || r.directAt === '7') continue;
      const at = norm(r.statnNm, L), dest = norm(r.statnTnm, L), k = leg.path.indexOf(at), st = r.trainSttus, ts = kst(r.recptnDt);
      if (k < 0 || !ts || nowMs - ts > 15 * 6e4) continue;
      if (k === 0 && st !== '2') continue; // 아직 출발 전
      if (k === leg.path.length - 1 && st === '2') continue; // 이미 도착
      if (L === '2') { if (+r.updnLine !== leg.updn) continue; }
      else { const p = linePath(L, leg.from, dest); if (!p || !p.includes(leg.to)) continue; }
      const eta = pathMin(L, leg.path.slice(k)) + (st === '3' ? 1.2 : st === '0' ? .3 : st === '2' ? -.2 : 0) - (nowMs - ts) / 6e4;
      if (eta > -1.5) out.push({ no: r.trainNo, arr: now + Math.max(0, eta), dest, at });
    }
    return out;
  }

  function schedule(leg, holiday) {
    for (const t of TT) {
      if (t.line !== leg.line) continue;
      const i = t.from.indexOf(leg.from), j = t.to.indexOf(leg.to); if (i < 0 || j < 0) continue;
      const p = linePath(t.line, t.from[0], t.to.at(-1)); if (p.indexOf(leg.from) >= p.indexOf(leg.to)) continue;
      const d = p.indexOf(leg.from) <= p.indexOf(t.at) ? -pathMin(t.line, p.slice(p.indexOf(leg.from), p.indexOf(t.at) + 1)) : pathMin(t.line, p.slice(p.indexOf(t.at), p.indexOf(leg.from) + 1));
      const seen = {}, all = ((holiday && t.hd) || t.wd).map(x => {
        const n = holiday && t.hd ? null : t.no?.[x.dest], i = seen[x.dest] = (seen[x.dest] ?? -1) + 1;
        return { ...x, no: n && x.t <= n[1] ? String(n[0] + 2 * i) : null };
      });
      return all.filter(x => p.indexOf(x.dest) >= p.indexOf(leg.to)).map(x => ({ sched: x.t + d, dest: x.dest, plan: x.no }));
    }
    return null;
  }

  /* 실시간 열차를 시간표 열차에 짝짓습니다. 열차번호를 알면 번호로, 모르면 순서를 지키며 붙입니다.
     열차는 시간표보다 일찍 가지 않으므로 '일찍 온 것'으로 보이는 짝에는 큰 벌점을 줍니다. */
  function align(sc, live, of) {
    const pair = {}, used = {};
    live.forEach((t, j) => { const i = sc.findIndex(s => s.plan && s.plan === t.no), d = i < 0 ? 99 : of(t) - sc[i].sched; if (d > -4 && d < 40) { pair[i] = j; used[j] = 1; } });
    const S = sc.map((s, i) => i).filter(i => !(i in pair)), J = live.map((t, j) => j).filter(j => !used[j]).sort((a, b) => of(live[a]) - of(live[b]));
    const cost = (i, j) => { const d = of(live[j]) - sc[i].sched; return sc[i].dest !== live[j].dest || d > 15 || d < -4 ? 99 : d >= -1 ? Math.max(0, d) : 3 - 5 * (d + 1); };
    const n = S.length, m = J.length, D = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0)), W = D.map(x => x.slice());
    for (let b = 1; b <= m; b++) { D[0][b] = b * 16; W[0][b] = 2; }
    for (let a = 1; a <= n; a++) for (let b = 1; b <= m; b++) {
      const o = [D[a - 1][b - 1] + cost(S[a - 1], J[b - 1]), D[a - 1][b], D[a][b - 1] + 16], k = o.indexOf(Math.min(...o)); D[a][b] = o[k]; W[a][b] = k;
    }
    for (let a = n, b = m; a > 0 && b > 0;) { const k = W[a][b]; if (k === 0) { pair[S[a - 1]] = J[b - 1]; a--; b--; } else if (k === 1) a--; else b--; }
    return pair;
  }

  function trainsFor(leg, { now, nowMs, holiday, feed, since = now }) {
    const live = nowMs == null ? [] : liveTrains(leg, feed, nowMs), sc = schedule(leg, holiday);
    const mk = (o, dep) => ({ ...o, dep, arr: dep + leg.min });
    if (!sc) return live.map(t => mk({ kind: 'live', dest: t.dest, at: t.at, no: t.no, express: t.express }, t.eta));
    const lo = sc.findIndex(s => s.sched > now - 40), win = lo < 0 ? [] : sc.slice(lo), si = {}, hit = {};
    for (const [i, j] of Object.entries(align(win, live, t => t.eta))) { si[+i + lo] = live[j]; hit[j] = 1; }
    const out = [], rl = nowMs == null ? [] : ridingTrains(leg, feed, nowMs), from = Math.min(since, now - leg.min - 20);
    // 지난 열차 중 아직 달리는 열차는 실제 위치로 도착 시각을 보정합니다
    const gone = sc.filter((s, i) => !(i in si) && s.sched < now && s.sched >= from - 1e-6), ride = align(gone, rl, t => t.arr - leg.min);
    gone.forEach((s, g) => {
      if (s.sched < since - 1e-6) return;
      const t = rl[ride[g]], o = { kind: 'past', dest: s.dest, sched: s.sched, dep: s.sched, arr: s.sched + leg.min };
      out.push(t ? { ...o, arr: Math.max(t.arr, now), at: t.at, no: t.no, diff: Math.floor(t.arr + 1e-6) - Math.floor(o.arr + 1e-6) } : o);
    });
    sc.forEach((s, i) => {
      const t = si[i];
      if (!t) { if (s.sched >= now) out.push(mk({ kind: 'time', dest: s.dest, sched: s.sched }, s.sched)); return; }
      out.push(mk({ kind: 'live', dest: s.dest, sched: s.sched, at: t.at, no: t.no, diff: Math.max(0, Math.floor(t.eta + 1e-6) - Math.floor(s.sched + 1e-6)) }, Math.max(t.eta, s.sched, now)));
    });
    live.forEach((t, j) => { if (!hit[j]) out.push(mk({ kind: 'live', dest: t.dest, at: t.at, no: t.no }, t.eta)); });
    return out.sort((a, b) => a.dep - b.dep);
  }

  // 첫 열차마다 이어 탈 열차를 붙여 여정 목록을 만듭니다.
  function plan(legs, { start, walk, feeds = [], nowMs, now, holiday, max = 7, bestFrom = start }) {
    const lists = legs.map((l, i) => trainsFor(l, { now, nowMs, holiday, feed: feeds[i], since: Math.min(start, now) }));
    let first = lists[0].filter(t => t.dep >= start - .01).slice(0, max);
    if (!first.length && !schedule(legs[0], holiday)) first = [{ kind: 'guess', dep: start + 4, arr: start + 4 + legs[0].min }];
    const opts = first.map(f => {
      const steps = [{ ...f, leg: legs[0] }]; let t = f.arr;
      for (let i = 1; i < legs.length; i++) {
        const ready = t + walk, all = lists[i], k = all.findIndex(x => Math.floor(x.dep + 1e-6) >= Math.floor(ready + 1e-6)), timed = schedule(legs[i], holiday);
        let n = all[k]; if (!n && timed) return null;
        // 실시간만 있는 노선은 지금 보이는 열차보다 한참 뒤면 추정으로 처리
        if (!n || (!timed && n.dep - ready > 15)) n = { kind: 'guess', dep: ready + 4, arr: ready + 4 + legs[i].min };
        steps.push({ ...n, leg: legs[i], ready, slack: Math.max(0, n.dep - ready), next: all[k + 1] }); t = n.arr;
      }
      return { steps, dep: f.dep, arr: t, total: t - f.dep };
    }).filter(Boolean);
    opts.forEach((o, i) => { o.later = opts.slice(i + 1).filter(p => Math.floor(p.arr) <= Math.floor(o.arr)).at(-1); });
    const ahead = opts.filter(o => o.dep >= bestFrom - .01), cand = ahead.length ? ahead : opts.slice(-1);
    const min = Math.min(...cand.map(o => Math.floor(o.arr))), best = cand.filter(o => Math.floor(o.arr) === min).at(-1);
    return { opts, best, lists };
  }
  /* 도착 뒤 셔틀을 이어 붙이고 추천을 고릅니다. 가장 이른 셔틀을 타는 열차 중
     셔틀까지 2분 이상 남고, 환승 여유가 있거나 환승을 한 번 놓쳐도 되는 가장 늦은 열차. 없으면 가장 이른 열차. 1시간 넘게 기다리는 셔틀은 붙이지 않아요 */
  function shuttle(opts, times, walk, from) {
    const f = m => Math.floor(m + 1e-6);
    for (const o of opts) {
      const ready = f(o.arr) + walk, k = times.findIndex(t => t >= ready);
      o.sh = k >= 0 && times[k] - ready <= 60 ? { t: times[k], slack: times[k] - ready, next: times[k + 1] } : null;
      const z = o.steps.at(-1); // 마지막 환승을 놓쳐도 다음 열차로 같은 셔틀을 탈 수 있는지
      if (o.sh) o.sh.backup = z.next && z.slack != null ? o.sh.t - f(z.next.arr) - walk : -1;
      o.safe = o.sh && o.sh.slack >= 2 && (o.sh.backup >= 2 || o.steps.every(s => s.slack == null || s.kind === 'guess' || s.slack >= 1));
    }
    const c = opts.filter(o => o.sh && o.dep >= from - .01); if (!c.length) return null;
    const t = Math.min(...c.map(o => o.sh.t)), same = c.filter(o => o.sh.t === t), best = same.filter(o => o.safe).at(-1) || same[0];
    for (const o of opts) o.later = o.sh ? opts.filter(p => p.dep > o.dep && p.sh?.t === o.sh.t).at(-1) : o.later;
    return best;
  }
  g.CORE = { shuttle, STATIONS, linesAt, findRoute, clock, hhmm, plan, trainsFor, schedule, liveTrains, linePath, norm };
})(typeof window === 'undefined' ? globalThis : window);
