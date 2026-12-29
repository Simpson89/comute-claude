{
  const { STATIONS, linesAt, findRoute, clock, hhmm, plan, trainsFor, norm } = CORE, { LINES, ARR_NAME, SHUTTLE, PRESETS } = DATA;
  const $ = i => document.getElementById(i), REFRESH = 20;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } } };
  const qs = new URLSearchParams(location.search), saved = (() => { try { return JSON.parse(store.get('trip')) || {}; } catch { return {}; } })();
  const ok = s => linesAt[s] ? s : null;
  const S = {
    from: ok(qs.get('from')) || ok(saved.from) || '킨텍스', to: ok(qs.get('to')) || ok(saved.to) || '선바위',
    walk: Math.min(20, Math.max(1, parseInt(qs.get('walk') || saved.walk, 10) || 4)), day: null, at: null, pick: null, back: 0, more: 0,
    sw: Math.min(15, Math.max(1, parseInt(saved.sw, 10) || 3)), sr: Math.min(60, Math.max(3, parseInt(saved.sr, 10) || 15)) // 셔틀까지 도보, 셔틀 이동 시간
  };
  let legs = null, feeds = [], url = (store.get('live') || window.LIVE_URL || '').replace(/\/+$/, ''), fetched = 0, err = '', busy = 0;
  const bare = s => s.replace(/\(.*$/, ''), stn = s => /역$/.test(bare(s)) ? bare(s) : bare(s) + '역';
  const dk = l => ['9', 'B', 'K', 'U', 'V', 'W'].includes(l) ? ' dk' : '';
  const tag = l => `<span class="tag${dk(l)}" style="--c:${LINES[l][1]}">${LINES[l][0]}</span>`;
  const dur = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ' ' + m % 60 + '분' : ''}` : `${m}분`; };
  const fl = m => Math.floor(m + 1e-6);

  const put = (id, h) => { const e = $(id); if (e._h !== h) { e._h = h; e.innerHTML = h; } }; // 바뀐 곳만 다시 그려요
  const keep = () => store.set('trip', JSON.stringify({ from: S.from, to: S.to, walk: S.walk, sw: S.sw, sr: S.sr }));
  function route() {
    legs = findRoute(S.from, S.to, S.walk); feeds = []; fetched = 0; S.pick = null; S.back = S.more = 0;
    $('from').value = bare(S.from); $('to').value = bare(S.to); $('walk').textContent = S.walk + '분';
    const back = PRESETS.some(([, b]) => b === S.from);
    put('pre', PRESETS.map(p => { const [a, b] = back ? [p[1], p[0]] : p; return `<button type="button" data-a="${esc(a)}" data-b="${esc(b)}" aria-pressed="${S.from === a && S.to === b}">${esc(bare(a))} → ${esc(bare(b))}</button>`; }).join(''));
    const c = legs ? [LINES[legs[0].line][1], LINES[legs.at(-1).line][1]] : ['#8a909c', '#8a909c'];
    document.documentElement.style.setProperty('--c1', c[0]); document.documentElement.style.setProperty('--c2', c[1]);
    keep();
    try { history.replaceState(null, '', `?from=${encodeURIComponent(S.from)}&to=${encodeURIComponent(S.to)}&walk=${S.walk}`); } catch { }
    draw(); load();
  }

  async function get(type, q) {
    const r = await fetch(`${url}/?type=${type}&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `오류 ${r.status}`); return j.rows || [];
  }
  async function load() {
    if (!url || !legs || document.hidden || S.day != null || (S.at != null && Math.abs(S.at - clock().min) > 90)) return;
    const id = ++busy, mine = legs; let good = 0, fail = '';
    const res = await Promise.all(mine.map(async l => {
      const [, , api, name] = LINES[l.line]; if (!api) return null;
      const jobs = [get('position', name)];
      if (l.line !== 'A') jobs.push(get('arrival', ARR_NAME[l.from] || bare(l.from))); // GTX-A는 위치 정보만 제공돼요
      const [p, a] = await Promise.allSettled(jobs);
      if (p.status === 'fulfilled' || a?.status === 'fulfilled') good++; else fail = p.reason?.name === 'TypeError' ? '중계 서버에 연결하지 못했어요' : p.reason?.name === 'TimeoutError' ? '응답이 늦어요' : p.reason?.message;
      return { position: p.value || [], arrival: a?.value || [] };
    }));
    if (id !== busy || mine !== legs) return;
    if (good) { feeds = res; fetched = Date.now(); err = ''; } else err = fail || '이 노선은 실시간 정보가 없어요';
    draw();
  }

  const where = t => t.at ? `지금 ${esc(stn(t.at))} 부근` : '';
  const num = t => t.no ? `<br>열차번호 <b>${esc(t.no)}</b>` : ''; // 실시간으로 잡힌 열차만 번호가 있어요
  const late = d => d >= 2 ? `<span class="late">${d}분 지연</span>` : `<span class="fine">정시</span>`;
  const ref = t => t.sched != null ? `시간표 ${hhmm(t.sched)}` : '';
  // 실시간 시각이 기본이고, 원래 시간표 시각은 참고로 붙입니다
  const state = (t, now, on) => t.kind === 'live' ? (t.sched != null ? `${late(t.diff)}, ${ref(t)}` : '<span class="fine">실시간</span>')
    : t.kind === 'past' ? (t.at ? late(t.diff) : t.arr > now ? '시간표대로면 이동 중' : '')
    : t.kind === 'guess' ? '예상 시각' : on ? '시간표 시각, 위치 정보 전' : '';

  function draw() {
    const nowMs = Date.now(), ck = clock(nowMs), holiday = S.day ?? ck.holiday, from = S.at ?? ck.min, today = S.day == null;
    const now = today ? ck.min : from, tt = legs && CORE.schedule(legs[0], holiday) && plan(legs, { start: 0, now: 0, walk: S.walk, holiday, max: 999 }).opts.map(x => ({ sched: x.dep })); // 다른 요일을 볼 때는 '지난 열차' 구분이 없어요
    let start = from;
    if (tt && S.back) start = Math.min(start, tt.filter(x => x.sched < from).slice(-S.back)[0]?.sched ?? start);
    if (typeof S.pick === 'number' && S.pick < start) start = S.pick;
    const useLive = today && (S.at == null || Math.abs(S.at - ck.min) <= 90) && fetched && nowMs - fetched < 180e3;
    for (const b of $('day').children) b.setAttribute('aria-pressed', String((b.dataset.h === '1') === holiday)); $('nowb').disabled = S.at == null && S.day == null;
    $('tl').innerHTML = `<b>${hhmm(from)}</b> ${S.at == null ? '지금' : '부터'}`; if (document.activeElement !== $('at')) $('at').value = hhmm(from);
    const st = $('status'); st.className = '';
    if (useLive) { st.className = 'on'; st.textContent = `실시간, ${Math.max(0, Math.round((nowMs - fetched) / 1000))}초 전`; }
    else if (err && url && today && S.at == null) { st.className = 'bad'; st.textContent = '실시간 끊김, 시간표 기준'; }
    else st.textContent = '시간표 기준';
    $('msg').textContent = !url ? '' : err ? err : useLive ? '연결됐어요.' : '';
    if (!legs) { put('hero', `<div class="empty"><b>${S.from === S.to ? '출발역과 도착역이 같아요' : '이어지는 경로를 찾지 못했어요'}</b>역을 다시 골라 주세요.</div>`); put('board', ''); put('shuttle', ''); put('list', ''); return; }
    const ctx = { now, walk: S.walk, holiday, feeds: useLive ? feeds : [], nowMs: useLive ? nowMs : null };
    const shIn = !holiday && S.to === SHUTTLE.station, shOut = !holiday && S.from === SHUTTLE.station, show = 7 + S.more + S.back;
    let { opts, best } = plan(legs, { ...ctx, start, bestFrom: from, max: show + (shIn ? 8 : 0) });
    if (shIn && opts.length) { best = CORE.shuttle(opts, SHUTTLE.in, S.sw, from) || best; opts = opts.slice(0, Math.max(show, opts.indexOf(best) + 2)); }
    const earlier = '<button type="button" class="more" data-go="back">지난 열차 보기</button>';
    if (!opts.length) {
      const n = plan(legs, { now: 0, start: 0, walk: S.walk, holiday: clock(nowMs + 864e5).holiday }).opts[0];
      put('hero', `<div class="empty"><b>오늘은 끝까지 가는 열차가 없어요</b>${n ? `다음 첫 열차는 ${hhmm(n.dep)}, ${esc(stn(S.to))} 도착은 ${hhmm(n.arr)}예요.` : ''}</div>`); put('board', ''); put('shuttle', ''); put('list', tt ? earlier : ''); return;
    }
    const o = opts.find(x => S.pick && (x.steps[0].sched ?? x.steps[0].no) === S.pick) || best, f = o.steps[0], wait = fl(o.dep) - fl(now), gone = f.kind === 'past';
    if (S.pick && S.at == null && !S.back && o.arr < now - 10) { S.pick = null; return draw(); } // 다 도착한 열차는 고정을 풀어요
    const guess = o.steps.some(s => s.kind === 'guess');

    const name = LINES[f.leg.line][0];
    let h = gone ? `<p class="say"><span class="nb">${hhmm(o.dep)} ${esc(name)}</span>, <span class="nb">${o.arr > now ? '가는 중이에요' : '지난 열차예요'}</span></p>
      <p class="sub">${esc(stn(S.to))} <b>${hhmm(o.arr)}</b> ${o.arr > now ? `도착 예정, <b>${dur(Math.max(1, fl(o.arr) - fl(now)))} 남음</b>` : `도착, 총 ${dur(fl(o.arr) - fl(o.dep))}`}</p><div class="trip">`
      : `<p class="say">${f.kind === 'guess' ? '약 ' : ''}${hhmm(o.dep)} ${esc(LINES[f.leg.line][0])}${/\d호선|선$/.test(LINES[f.leg.line][0]) ? '을' : '를'} 타세요</p>
      <p class="sub">${today && (S.at == null || wait >= 0) && wait < 60 ? `<b>${wait <= 0 ? '곧 출발' : dur(wait) + ' 뒤 출발'}</b>, ` : ''}${esc(stn(S.to))} ${guess ? '약 ' : ''}<b>${hhmm(o.arr)}</b> 도착${o.sh ? `, <b class="nb">${hhmm(o.sh.t)} 셔틀</b>` : `, 총 ${dur(fl(o.arr) - fl(o.dep))}`}</p><div class="trip">`;
    o.steps.forEach((s, i) => {
      const c = `style="--c:${LINES[s.leg.line][1]}"`, last = i === o.steps.length - 1;
      h += `<div class="tm">${hhmm(s.dep)}</div><div class="rail dot a" ${c}></div><div class="nm">${esc(stn(s.leg.from))}</div>
        <div></div><div class="rail" ${c}></div><div class="mid">${tag(s.leg.line)}<b>${s.dest ? esc(s.dest) + '행' : ''}</b> ${[dur(s.leg.min), `${s.leg.path.length - 1}개 역`].join(', ')}${state(s, now, useLive) ? `<br>${state(s, now, useLive)}` : ''}${where(s) ? `<br>${where(s)}` : ''}${num(s)}</div>
        <div class="tm">${hhmm(s.arr)}</div><div class="rail dot z" ${c}></div><div class="nm">${esc(stn(s.leg.to))}</div>`;
      if (!last) {
        const n = o.steps[i + 1], slack = fl(n.dep) - fl(s.arr) - S.walk, k = n.kind === 'guess' ? '' : slack <= 1 ? 'tight' : slack <= 6 ? 'good' : '';
        const line = n.kind === 'guess' ? '열차 시각 정보가 없는 노선이에요' : slack <= 0 ? '여유 없이 바로 타야 해요' : slack === 1 ? '여유 1분, 빠듯해요' : `승강장에서 ${slack}분 기다려요`;
        h += `<div></div><div class="rail x"></div><div class="xfer ${k}"><b>${line}</b>걸어서 ${S.walk}분${n.kind === 'guess' ? ', 대기 4분으로 계산했어요' : ''}${n.next && slack <= 3 ? `. 놓치면 ${hhmm(n.next.dep)}${n.next.dest ? ' ' + esc(n.next.dest) + '행' : ''}${o.sh && i === o.steps.length - 2 && o.sh.backup >= 0 ? `, 그래도 ${hhmm(o.sh.t)} 셔틀은 탈 수 있어요` : ''}` : ''}</div>`;
      }
    });
    if (o.sh) {
      const { t, slack, next } = o.sh, c = 'style="--c:var(--bus)"';
      h += `<div></div><div class="rail x"></div><div class="xfer ${slack <= 1 ? 'tight' : slack <= 10 ? 'good' : ''}"><b>${slack <= 0 ? '여유 없이 바로 타야 해요' : slack === 1 ? '여유 1분, 빠듯해요' : `셔틀을 ${slack}분 기다려요`}</b>${SHUTTLE.exit}까지 걸어서 ${S.sw}분${slack <= 3 ? (next ? `. 놓치면 ${hhmm(next)}` : '. 마지막 셔틀이에요') : ''}</div>
        <div class="tm">${hhmm(t)}</div><div class="rail dot" ${c}></div><div class="nm"><span class="tag" ${c}>셔틀</span> 출발</div>`;
    }
    h += '</div>';
    if (shIn && !o.sh && o.arr + S.sw > SHUTTLE.in.at(-1) && o.arr < SHUTTLE.in.at(-1) + 90) h += `<p class="note">아침 셔틀은 ${hhmm(SHUTTLE.in.at(-1))}이 마지막이라 이 열차로는 못 타요.</p>`;
    if (o.later && !gone && o.sh) h += `<p class="note">${hhmm(o.later.dep)} 열차도 같은 ${hhmm(o.sh.t)} 셔틀을 탈 수 있어요.${o.later.safe ? '' : ' 다만 갈아타는 시간이 빠듯해요.'}</p>`;
    else if (o.later && !gone) h += `<p class="note">${hhmm(o.later.dep)} 열차를 타도 도착 시각은 같아요. ${fl(o.later.dep) - fl(o.dep)}분 더 있다 나가도 돼요.</p>`;
    put('hero', h);

    // 선바위역 셔틀
    const stp = (id, label, v) => `<div class="step"><span>${label}</span><button type="button" data-sh="${id}" data-d="-1" aria-label="${label} 1분 줄이기">−</button><output>${v}분</output><button type="button" data-sh="${id}" data-d="1" aria-label="${label} 1분 늘리기">+</button></div>`;
    let sh = '';
    if (shIn) {
      const lastT = SHUTTLE.in.at(-1), ref0 = S.at ?? ck.min;
      if (ref0 <= lastT) sh = `<h2>선바위역 셔틀</h2><p>${SHUTTLE.exit}에서 출발해요. 도로 사정에 따라 늦을 수 있어요.</p><ul class="chips">${SHUTTLE.in.map(t => `<li class="${o.sh?.t === t ? 'on' : t < now ? 'no' : ''}">${hhmm(t)}</li>`).join('')}</ul><div class="opts">${stp('sw', '셔틀까지 도보', S.sw)}</div>`;
    } else if (shOut) {
      const t1 = today ? ck.min : 0, list = SHUTTLE.out.filter(t => t >= t1 && t - t1 <= (today ? 600 : 1440));
      if (list.length) sh = `<h2>퇴근 셔틀 타고 갈 때</h2><p>셔틀에서 내려 바로 이어 타는 열차예요. 누르면 위에 자세히 나와요.</p><ul class="next">${list.map(t => {
        const at = t + S.sr + S.sw, p = plan(legs, { ...ctx, start: at, max: 4 }).best;
        return p ? `<li class="${S.at === at ? 'on' : ''}"><button type="button" class="card" data-at="${at}"><strong>${hhmm(t)} 셔틀</strong>${hhmm(p.dep)} ${LINES[p.steps[0].leg.line][0]}<br><b>${hhmm(p.arr)}</b> ${esc(stn(S.to))} 도착</button></li>` : '';
      }).join('')}</ul><div class="opts">${stp('sr', '셔틀 이동', S.sr)}${stp('sw', '승강장까지 도보', S.sw)}</div>`;
    }
    put('shuttle', sh);

    // 이미 환승역에 있을 때 보는 승강장 현황
    put('board', S.at != null || !today ? '' : legs.slice(1).map((l, i) => {
      const t = trainsFor(l, { ...ctx, now: ck.min, feed: ctx.feeds[i + 1] }).filter(x => x.dep >= ck.min - .5).slice(0, 4); if (!t.length) return '';
      return `<h2>지금 ${esc(stn(l.from))}이라면</h2><p>${LINES[l.line][0]}까지 ${S.walk}분 걸어서 탈 수 있는 열차</p><ul class="next">${t.map(x => {
        const m = fl(x.dep) - fl(ck.min), can = m - S.walk;
        return `<li class="${can < 0 ? 'no' : ''}"><strong>${m <= 0 ? '곧 도착' : m + '분 뒤'}</strong>${hhmm(x.dep)}${x.dest ? ' ' + esc(x.dest) + '행' : ''}<br>${can < 0 ? '못 타요' : can <= 1 ? '<span class="late">서둘러야 타요</span>' : `<span class="fine">${can}분 여유</span>`}${state(x, now, useLive) ? `<br>${state(x, now, useLive)}` : ''}${x.at ? `<br>${where(x)}` : ''}${num(x)}</li>`;
      }).join('')}</ul>`;
    }).join(''));

    const t0 = opts[0].dep, span = Math.max(...opts.map(x => x.arr)) - t0, pos = (a, b) => `left:${(a - t0) / span * 100}%;width:${Math.max(0, b - a) / span * 100}%`;
    put('list', `<h2>열차 비교</h2><p>${legs.length > 1 ? '빗금은 걷기, 붉은색은 승강장 대기예요. 누르면 위에 자세히 나와요.' : '누르면 위에 자세히 나와요.'}</p>${tt && tt.some(x => x.sched < start - .01) ? earlier : ''}<div id="rows">${opts.map(x => {
      const sl = x.steps.slice(1).map((s, i) => s.kind === 'guess' ? null : fl(s.dep) - fl(x.steps[i].arr) - S.walk), w = sl.every(v => v != null) ? sl.reduce((a, b) => a + b, 0) : null;
      const past = x.steps[0].kind === 'past', m = past ? (x.arr > now ? '<em>이동 중</em>, ' : '지난 열차, ') : x === best ? '<em>추천</em>, ' : Math.min(...sl.filter(v => v != null), 9) <= 0 ? '<em class="t">환승 빠듯</em>, ' : '', bus = x.sh ? `<span class="ref"><span class="tag" style="--c:var(--bus)">셔틀</span> <b>${hhmm(x.sh.t)}</b> ${x.sh.slack <= 0 ? '<span class="late">바로 타야 해요</span>' : `${x.sh.slack}분 여유`}</span>` : '';
      return `<button type="button" class="opt${past ? ' gone' : ''}" aria-pressed="${x === o}" data-k="${esc(x.steps[0].sched ?? x.steps[0].no ?? '')}"><span class="h"><b>${hhmm(x.dep)} → ${hhmm(x.arr)}</b><span>${m}${legs.length > 1 && w != null ? `대기 ${w}분, ` : ''}총 ${dur(fl(x.arr) - fl(x.dep))}</span></span>
        <span class="bar" style="display:block">${x.steps.map((s, i) => (i ? `<i class="w" style="${pos(x.steps[i - 1].arr, x.steps[i - 1].arr + S.walk)}"></i><i class="s" style="${pos(x.steps[i - 1].arr + S.walk, s.dep)}"></i>` : '') + `<i style="--c:${LINES[s.leg.line][1]};${pos(s.dep, s.arr)}"></i>`).join('')}</span>${x.steps.some(s => s.kind === 'live' && s.sched != null) ? `<span class="ref">시간표 ${x.steps.filter(s => s.sched != null).map(s => `${LINES[s.leg.line][0]} ${hhmm(s.sched)}`).join(', ')}</span>` : ''}${bus}</button>`;
    }).join('')}</div>${tt && opts.length >= 7 + S.more ? '<button type="button" class="more" data-go="more">다음 열차 더 보기</button>' : ''}`);
    $('foot').textContent = guess ? '시간표가 없는 구간은 역당 평균 시간으로 계산한 예상치예요. 실시간을 연결하면 열차 시각이 반영돼요.' : 'GTX-A는 운영사 공식 시간표, 4호선은 공개 시간표(2026년 12월 24일 확인) 기준이에요.';
  }

  // 역 검색
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', cho = s => [...s].map(c => { const n = c.charCodeAt(0) - 0xAC00; return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : c; }).join('');
  const IDX = STATIONS.map(s => [s, cho(s)]); let hits = [], sel = 0, field = null;
  const KO = '킨텍스 서울역 선바위 강남 홍대입구 김포공항'.split(' ');
  function search(v) {
    v = v.trim().replace(/\s/g, ''); if (!v) return KO; const w = v.length > 1 && v !== '서울역' ? v.replace(/역$/, '') : v, c = /^[ㄱ-ㅎ]+$/.test(w);
    return IDX.filter(([s, k]) => (c ? k : s).includes(w)).sort((a, b) => (c ? a[1] : a[0]).indexOf(w) - (c ? b[1] : b[0]).indexOf(w) || a[0].length - b[0].length).slice(0, 12).map(x => x[0]);
  }
  function suggest() {
    $('sug').hidden = !hits.length; field?.setAttribute('aria-expanded', String(!!hits.length));
    $('sug').innerHTML = hits.map((s, i) => `<li role="option" aria-selected="${i === sel}" data-s="${esc(s)}">${esc(stn(s))}<i>${[...new Map([...linesAt[s]].map(l => [LINES[l][0].split(' ')[0], l])).values()].map(tag).join('')}</i></li>`).join('');
  }
  const close = () => { hits = []; suggest(); };
  function choose(s) { const k = field.id; S[k] = s; close(); field.blur(); field = null; route(); }
  for (const id of ['from', 'to']) {
    const e = $(id);
    e.addEventListener('focus', () => { field = e; e.value = ''; e.placeholder = bare(S[id]); hits = search(''); sel = 0; suggest(); });
    e.addEventListener('input', () => { hits = search(e.value); sel = 0; suggest(); });
    e.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== e) { e.value = bare(S[id]); if (field === e) { close(); field = null; } } }, 150));
    e.addEventListener('keydown', v => {
      if (v.isComposing) return;
      if (v.key === 'ArrowDown' || v.key === 'ArrowUp') { v.preventDefault(); sel = (sel + (v.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1); suggest(); }
      else if (v.key === 'Enter') { v.preventDefault(); if (hits[sel] && e.value) choose(hits[sel]); } else if (v.key === 'Escape') e.blur();
    });
  }
  $('sug').addEventListener('pointerdown', e => e.preventDefault());
  $('sug').addEventListener('click', e => { const l = e.target.closest('li'); if (l && field) choose(l.dataset.s); });
  $('form').addEventListener('submit', e => e.preventDefault());
  $('pre').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.from = b.dataset.a; S.to = b.dataset.b; route(); });
  $('swap').addEventListener('click', () => { [S.from, S.to] = [S.to, S.from]; route(); });
  $('shuttle').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sh) { const k = b.dataset.sh, [lo, hi] = k === 'sw' ? [1, 15] : [3, 60]; S[k] = Math.min(hi, Math.max(lo, S[k] + +b.dataset.d)); keep(); draw(); }
    else { S.at = +b.dataset.at; reset(); scrollTo(0, 0); }
  });
  const walk = d => { S.walk = Math.min(20, Math.max(1, S.walk + d)); route(); };
  $('wm').addEventListener('click', () => walk(-1)); $('wp').addEventListener('click', () => walk(1));
  $('day').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const h = b.dataset.h === '1'; S.day = h === clock().holiday ? null : h; reset(); });
  $('at').addEventListener('input', e => { if (!e.target.value) S.at = null; else { const [h, m] = e.target.value.split(':').map(Number); S.at = h * 60 + m + (h < 3 ? 1440 : 0); } reset(); });
  const reset = () => { S.pick = null; S.back = S.more = 0; draw(); load(); };
  const shift = d => { S.at = Math.min(1500, Math.max(300, fl(S.at ?? clock().min) + d)); S.pick = null; S.back = S.more = 0; draw(); clearTimeout(lt); lt = setTimeout(load, 600); };
  let lt = 0;
  // 누르면 1분, 꾹 누르면 계속 이동
  for (const [id, d] of [['tm', -1], ['tp', 1]]) {
    const b = $(id); let t = 0, held = false;
    const stop = () => { clearTimeout(t); t = 0; };
    b.addEventListener('pointerdown', e => { if (e.button) return; held = false; const go = () => { held = true; shift(d); t = setTimeout(go, 90); }; t = setTimeout(go, 450); });
    for (const n of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(n, stop);
    b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('click', () => { if (held) held = false; else shift(d); });
  }
  $('nowb').addEventListener('click', () => { S.at = S.day = null; reset(); });
  $('list').addEventListener('click', e => { const g = e.target.closest('.more'); if (g) { S[g.dataset.go] += 5; draw(); return; } const b = e.target.closest('.opt'); if (!b) return; const k = b.dataset.k; S.pick = k !== '' && !isNaN(k) && !/^0/.test(k) ? +k : k; draw(); $('hero').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); });
  $('url').value = url;
  $('save').addEventListener('click', () => {
    const v = $('url').value.trim().replace(/\/+$/, '');
    if (v && !/^https:\/\/[^\s/]+/.test(v)) { $('msg').textContent = 'https://로 시작하는 주소를 넣어 주세요.'; return; }
    url = v; store.set('live', v || null); feeds = []; fetched = 0; err = ''; draw(); if (v) { $('msg').textContent = '연결하는 중이에요.'; load(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { draw(); load(); } });
  setInterval(() => { if (!document.hidden && !field) draw(); }, 1000);
  setInterval(load, REFRESH * 1000);
  route();
}
