// 서울시 실시간 지하철 API 중계(Cloudflare Worker).
// 원본 API는 http만 지원해서 https인 GitHub Pages에서 바로 부를 수 없습니다. 인증키는 SEOUL_KEY 비밀 변수에만 둡니다.
const LINES = ['1호선', '2호선', '3호선', '4호선', '5호선', '6호선', '7호선', '8호선', '9호선', 'GTX-A', '경의중앙선', '공항철도', '경춘선', '수인분당선', '신분당선', '우이신설선', '서해선', '경강선', '신림선'];

export default {
  async fetch(req, env, ctx) {
    const allowed = (env.ALLOW_ORIGIN || 'https://simpson89.github.io').split(',').map(s => s.trim());
    const origin = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0], 'Vary': 'Origin', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'GET') return out({ error: 'GET만 지원해요' }, 405);
    if (!allowed.includes(origin)) return out({ error: '허용된 앱에서만 쓸 수 있어요' }, 403);
    if (!env.SEOUL_KEY) return out({ error: 'SEOUL_KEY가 설정되지 않았어요' }, 500);

    const u = new URL(req.url), type = u.searchParams.get('type'), q = (u.searchParams.get('q') || '').trim();
    if (type === 'position' ? !LINES.includes(q) : type !== 'arrival' || !/^[가-힣0-9A-Za-z().,·\s]{1,30}$/.test(q)) return out({ error: '잘못된 요청이에요' }, 400);

    // 같은 요청은 15초 동안 재사용해 하루 1,000건 한도를 아낍니다.
    const cache = caches.default, ck = new Request(`https://cache.local/${type}/${encodeURIComponent(q)}`);
    const hit = await cache.match(ck); if (hit) return new Response(hit.body, { headers: cors });

    const svc = type === 'position' ? 'realtimePosition' : 'realtimeStationArrival';
    try {
      const r = await fetch(`http://swopenapi.seoul.go.kr/api/subway/${env.SEOUL_KEY}/json/${svc}/0/200/${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
      const j = await r.json(), e = j.errorMessage || j;
      if (e.code === 'INFO-200') return out({ rows: [] });
      if (e.code !== 'INFO-000') return out({ error: `서울시 API: ${e.message || e.code}` }, 502);
      const body = JSON.stringify({ rows: j.realtimePositionList || j.realtimeArrivalList || [] });
      ctx.waitUntil(cache.put(ck, new Response(body, { headers: { 'Cache-Control': 'max-age=15' } })));
      return new Response(body, { headers: cors });
    } catch { return out({ error: '서울시 API가 응답하지 않아요' }, 504); }
  }
};
