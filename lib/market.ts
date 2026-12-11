// 市場熱度：查關鍵字的實際銷量訊號與聲量
// - Yahoo購物中心：搜尋結果每件商品附「近期售出」「累計售出」「評分」「評論數」（依熱銷排序）
// - 露天拍賣：公開 API 提供每件商品累計售出數量
// - BigGo：各通路上架的商品與價格（含蝦皮、momo、酷澎），不提供銷量
// 各平台搜尋是模糊比對，結果再用 lib/match.ts 分成精確產品／同系列／相關競品
// - Google 新聞：近 7／30 天新聞則數
// - 本站論壇資料（PTT、Dcard、Threads…）：近 30 天討論則數
// - Google 搜尋建議：相關關鍵字；Google 搜尋趨勢：盡量取得，常被限流時略過
// momo、蝦皮、酷澎本身不對伺服器公開銷售數字，所以無法直接查。
import { adminDb } from './db';
import { parseBiggo } from './biggo';
import { makeMatcher, learnParents, norm } from './match';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';

async function get(url: string, ms = 15000, headers: Record<string, string> = {}) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-TW,zh;q=0.9', ...headers },
      cache: 'no-store',
      signal: AbortSignal.timeout(ms),
    });
    return { status: r.status, text: await r.text(), headers: r.headers };
  } catch {
    return { status: 0, text: '', headers: null as Headers | null };
  }
}
const n = (v: any) => { const x = Number(v); return Number.isFinite(x) ? x : null; };
const decode = (s: string) =>
  s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export type MItem = {
  src: 'yahoo' | 'ruten' | 'biggo';
  title: string;
  brand: string | null;
  store: string | null;
  cat: string | null;
  price: number | null;
  recent: number | null; // Yahoo 近期售出（熱銷排序依據，Yahoo 未公開統計區間）
  sold: number | null; // 累計售出
  rating: number | null;
  reviews: number | null;
  url: string;
  image: string | null;
  delta?: number | null; // 與上次查詢相比的累計售出增加量
};
type Src<T> = { status: number; total: number | null; items: T[] };

// ---------- Yahoo購物中心 ----------
export async function yahooMall(q: string): Promise<Src<MItem>> {
  const r = await get(`https://tw.buy.yahoo.com/search/product?p=${encodeURIComponent(q)}&sort=-sales`);
  if (r.status !== 200) return { status: r.status, total: null, items: [] };
  const total = n(r.text.match(/找到([\d,]+)筆/)?.[1]?.replace(/,/g, ''));
  const raw = r.text.match(/<script id="isoredux-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  let hits: any[] = [];
  try { hits = JSON.parse(raw || '{}')?.search?.ecsearch?.hits || []; } catch { /* 版面改了 */ }
  const items: MItem[] = hits.map((h) => ({
    src: 'yahoo' as const,
    title: h.ec_title || h.pres_data?.productname_disp || '',
    brand: h.ec_brand || null,
    store: h.pres_data?.substationname || null,
    cat: String(h.ec_catnamefull || h.pres_data?.catname_full || '').split('\t').pop() || null,
    price: n(h.ec_price),
    recent: n(h.ec_sales_count),
    sold: n(h.ec_total_sales_count),
    rating: n(h.ec_global_rating) || null,
    reviews: n(h.ec_rating_count),
    url: h.ec_item_url || h.pres_data?.producturl || '',
    image: h.ec_image || null,
  })).filter((i) => i.title && i.url);
  return { status: 200, total, items };
}

// ---------- 露天拍賣 ----------
export async function ruten(q: string): Promise<Src<MItem>> {
  const H = { Referer: 'https://www.ruten.com.tw/' };
  const s = await get(`https://rtapi.ruten.com.tw/api/search/v3/index.php/core/prod?q=${encodeURIComponent(q)}&type=direct&sort=rnk%2Fdc&offset=1&limit=40`, 12000, H);
  if (s.status !== 200) return { status: s.status, total: null, items: [] };
  let ids: string[] = []; let total: number | null = null;
  try { const j = JSON.parse(s.text); total = n(j.TotalRows); ids = (j.Rows || []).map((x: any) => String(x.Id)); } catch { /* */ }
  if (!ids.length) return { status: 200, total, items: [] };
  const d = await get(`https://rtapi.ruten.com.tw/api/prod/v2/index.php/prod?id=${ids.join(',')}`, 12000, H);
  let rows: any[] = [];
  try { rows = JSON.parse(d.text) || []; } catch { /* */ }
  const items: MItem[] = rows.map((p) => ({
    src: 'ruten' as const,
    title: p.ProdName || '',
    brand: null,
    store: null,
    cat: null,
    price: n(p.PriceRange?.[0]),
    recent: null,
    sold: n(p.SoldQty),
    rating: null,
    reviews: null,
    url: `https://www.ruten.com.tw/item/show?${p.ProdId}`,
    image: p.Image ? `https://gcs.rimg.com.tw${p.Image}` : null,
  })).filter((i) => i.title);
  return { status: 200, total, items };
}

// ---------- BigGo：各通路的上架商品（不提供銷量，但能看到精確產品在哪些通路賣、價格多少） ----------
export async function biggo(q: string): Promise<Src<MItem> & { facets: { name: string; count: number }[] }> {
  const url = `https://biggo.com.tw/s/${encodeURIComponent(q)}/`;
  let r = await get(url, 12000, { Accept: 'text/html' });
  if (r.status !== 200 || !/ProductItemListPC_product-item-list-PC/.test(r.text)) {
    r = await get(`https://r.jina.ai/${url}`, 20000, { 'X-Return-Format': 'html' });
  }
  const facets: { name: string; count: number }[] = [];
  for (const m of Array.from(r.text.matchAll(/CustomStore_store-name[^"]*">([^<]+?)\s*\((\d+)\)<\/span>/g))) {
    const name = decode(m[1]).trim();
    if (!facets.some((s) => s.name === name)) facets.push({ name, count: Number(m[2]) });
  }
  const items: MItem[] = parseBiggo(r.text, true).map((i) => ({
    src: 'biggo' as const, title: i.title, brand: null, store: i.storeName, cat: null, price: i.price,
    recent: null, sold: null, rating: null, reviews: null, url: i.url, image: i.image ?? null,
  }));
  const ok = items.length > 0 || facets.length > 0;
  return { status: ok ? 200 : r.status || 0, total: facets.length ? sum(facets.map((f) => f.count)) : null, items, facets };
}

// ---------- Google 新聞則數（每個關鍵詞都要出現） ----------
export async function newsCount(terms: string[]) {
  const query = terms.map((t) => `"${t}"`).join(' ');
  const r = await get(`https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:1y`)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, 12000);
  if (r.status !== 200) return { status: r.status, d7: null, d30: null, d365: null, latest: [] as { title: string; source: string; url: string; at: string }[] };
  const now = Date.now();
  const list = r.text.split('<item>').slice(1).map((it) => {
    const title = decode(it.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
    const source = decode(it.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '');
    return {
      title: source && title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title,
      source,
      url: decode(it.match(/<link>([\s\S]*?)<\/link>/)?.[1] || ''),
      at: new Date(it.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1] || 0).toISOString(),
    };
  }).filter((x) => x.title);
  list.sort((a, b) => b.at.localeCompare(a.at));
  return {
    status: 200,
    d7: list.filter((x) => now - Date.parse(x.at) < 7 * 86400_000).length,
    d30: list.filter((x) => now - Date.parse(x.at) < 30 * 86400_000).length,
    d365: list.length, // Google 每次最多回 100 則，100 代表「100 則以上」
    latest: list.slice(0, 6),
  };
}

// ---------- 本站論壇資料（標題或摘要包含每個關鍵詞） ----------
export async function forumCount(terms: string[]) {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  let qb = adminDb().from('ec_forum_posts').select('url,source,title,excerpt,pushes,posted_at,last_seen').gte('last_seen', since);
  // 第一個詞先用資料庫篩，其餘在下面比對（標題或摘要都算）
  const clean = terms.map((t) => t.replace(/[%_,()]/g, ' ').trim()).filter(Boolean);
  if (clean[0]) qb = qb.or(`title.ilike.%${clean[0]}%,excerpt.ilike.%${clean[0]}%`);
  const { data, error } = await qb.order('posted_at', { ascending: false, nullsFirst: false }).limit(500);
  if (error) return { status: 500, d30: null, latest: [] as any[] };
  const hit = (data || []).filter((p) => { const t = norm(`${p.title} ${p.excerpt || ''}`); return clean.every((w) => t.includes(norm(w))); });
  return { status: 200, d30: hit.length, latest: hit.slice(0, 6) };
}

// ---------- Google 搜尋建議（相關關鍵字） ----------
export async function suggest(q: string): Promise<string[]> {
  const r = await get(`https://suggestqueries.google.com/complete/search?client=firefox&hl=zh-TW&gl=tw&q=${encodeURIComponent(q)}`, 8000);
  try { return (JSON.parse(r.text)?.[1] || []).filter((s: string) => s.trim() !== q.trim()).slice(0, 10); } catch { return []; }
}

// ---------- Google 搜尋趨勢（相對熱度 0-100，常被限流，取不到就回 null） ----------
export type TrendSeries = { keywords: string[]; points: { t: string; v: number[] }[] };
export async function googleTrends(kws: string[]): Promise<{ status: number; data: TrendSeries | null }> {
  const home = await get('https://trends.google.com/trends/?geo=TW', 8000);
  const cookie = (home.headers?.get('set-cookie') || '').split(/,(?=\s*\w+=)/).map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
  const H: Record<string, string> = cookie ? { Cookie: cookie } : {};
  const req = { comparisonItem: kws.map((k) => ({ keyword: k, geo: 'TW', time: 'today 12-m' })), category: 0, property: '' };
  const ex = await get(`https://trends.google.com/trends/api/explore?hl=zh-TW&tz=-480&req=${encodeURIComponent(JSON.stringify(req))}`, 10000, H);
  if (ex.status !== 200) return { status: ex.status, data: null };
  let w: any;
  try { w = JSON.parse(ex.text.slice(ex.text.indexOf('{'))).widgets?.find((x: any) => x.id === 'TIMESERIES'); } catch { /* */ }
  if (!w) return { status: 500, data: null };
  const ml = await get(`https://trends.google.com/trends/api/widgetdata/multiline?hl=zh-TW&tz=-480&req=${encodeURIComponent(JSON.stringify(w.request))}&token=${w.token}`, 10000, H);
  if (ml.status !== 200) return { status: ml.status, data: null };
  try {
    const tl = JSON.parse(ml.text.slice(ml.text.indexOf('{'))).default.timelineData as any[];
    return { status: 200, data: { keywords: kws, points: tl.map((p) => ({ t: new Date(Number(p.time) * 1000).toISOString().slice(0, 10), v: p.value })) } };
  } catch { return { status: 500, data: null }; }
}

// ---------- 彙整 ----------
export type Summary = {
  yahooRecent: number; yahooSold: number; rutenSold: number;
  listings: number; stores: number; priceMin: number | null; priceMed: number | null;
  news30: number | null; news7: number | null; news365?: number | null; forum30: number | null;
  simCount: number; simRecent: number; simSold: number;
};
export type KeywordReport = {
  q: string;
  at: string;
  rule: string;
  relRule: string | null;
  relQuery: string | null;
  parents: string[];
  exact: MItem[]; // 精確產品（含 BigGo 各通路上架）
  line: MItem[]; // 同品牌／同系列其他產品
  similar: MItem[]; // 相關競品
  excluded: number;
  sources: { yahoo: { status: number; total: number | null }; ruten: { status: number; total: number | null }; biggo: { status: number; total: number | null } };
  news: Awaited<ReturnType<typeof newsCount>>;
  forum: Awaited<ReturnType<typeof forumCount>>;
  suggest: string[];
  summary: Summary;
  prev: { at: string; summary: Summary } | null;
};
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b || 0), 0);
const median = (xs: number[]) => { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

// 依品牌／品類加總（Yahoo 有品牌與品類欄位）
export function breakdown(items: MItem[], key: 'brand' | 'cat') {
  const m = new Map<string, { name: string; recent: number; sold: number; count: number }>();
  for (const i of items) {
    const k = (i[key] || '').trim();
    if (!k || i.src !== 'yahoo') continue;
    const e = m.get(k) || { name: k, recent: 0, sold: 0, count: 0 };
    e.recent += i.recent || 0; e.sold += i.sold || 0; e.count += 1;
    m.set(k, e);
  }
  return Array.from(m.values()).sort((a, b) => b.recent - a.recent || b.sold - a.sold).slice(0, 10);
}

export const splitKeywords = (q: string) =>
  Array.from(new Set(q.split(/[,，、|｜]|\s+vs\.?\s+/i).map((s) => s.trim().slice(0, 60)).filter(Boolean))).slice(0, 3);

export type LookupOpt = { must?: string; exclude?: string; rel?: string };
const key = (q: string, o: LookupOpt) => [q, o.must, o.exclude, o.rel].map((x) => norm(x || '')).join('|');

export async function lookup(q: string, opt: LookupOpt = {}, save = true): Promise<KeywordReport> {
  const m = makeMatcher(q, opt);
  const none = { status: 0, total: null, items: [] as MItem[], facets: [] };
  const rq = m.relQueries;
  const [y, r, b, ry, rr, rb, ry2, rb2, news, forum, sug] = await Promise.all([
    yahooMall(q), ruten(q), biggo(q),
    rq[0] ? yahooMall(rq[0]) : none, rq[0] ? ruten(rq[0]) : none, rq[0] ? biggo(rq[0]) : none,
    rq[1] ? yahooMall(rq[1]) : none, rq[1] ? biggo(rq[1]) : none,
    newsCount(m.terms), forumCount(m.terms), suggest(q),
  ]);
  const seen = new Set<string>();
  const dedupe = (xs: MItem[]) => xs.filter((i) => (seen.has(i.url) ? false : (seen.add(i.url), true)));
  let all = dedupe([...y.items, ...r.items, ...b.items, ...ry.items, ...rr.items, ...rb.items, ...ry2.items, ...rb2.items]);
  // 從精確產品學出上層品牌，再搜「上層品牌＋系列」找同系列其他產品
  const parents = learnParents(all.filter((i) => m.classify(i.title) === 'exact').map((i) => i.title), m.brand, q);
  if (m.brandRaw) {
    const lq = `${parents.find((p) => /[\u4e00-\u9fff]/.test(p)) || parents[0] || ''} ${m.brandRaw}`.trim();
    const [ly, lb] = await Promise.all([yahooMall(lq), biggo(lq)]);
    all = all.concat(dedupe([...ly.items, ...lb.items]));
  }
  const exact: MItem[] = [], line: MItem[] = [], similar: MItem[] = [];
  let excluded = 0;
  for (const i of all) {
    const g = m.classify(i.title, parents);
    if (g === 'exact') exact.push(i); else if (g === 'line') line.push(i); else if (g === 'similar') similar.push(i); else excluded++;
  }
  const bySales = (a: MItem, b: MItem) => (b.recent ?? -1) - (a.recent ?? -1) || (b.sold ?? -1) - (a.sold ?? -1) || (a.price ?? 0) - (b.price ?? 0);
  [exact, line, similar].forEach((l) => l.sort(bySales));
  const ex = (src: MItem['src']) => exact.filter((i) => i.src === src);
  const prices = exact.map((i) => i.price).filter((p): p is number => !!p);
  const simSales = similar.filter((i) => i.src !== 'biggo');
  const summary: Summary = {
    yahooRecent: sum(ex('yahoo').map((i) => i.recent)),
    yahooSold: sum(ex('yahoo').map((i) => i.sold)),
    rutenSold: sum(ex('ruten').map((i) => i.sold)),
    listings: exact.length,
    stores: new Set(exact.map((i) => (i.src === 'biggo' ? i.store : i.src))).size,
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMed: median(prices),
    news30: news.d30, news7: news.d7, news365: news.d365, forum30: forum.d30,
    simCount: similar.length, simRecent: sum(simSales.map((i) => i.recent)), simSold: sum(simSales.map((i) => i.sold)),
  };
  const db = adminDb();
  const qk = key(q, opt);
  // 上一次的查詢：用來算「累計售出」的增加量（= 這段期間實際賣出的件數）
  let prev: KeywordReport['prev'] = null;
  try {
    const { data } = await db.from('ec_market_snapshots').select('captured_at,summary,items')
      .eq('q', qk).lt('captured_at', new Date(Date.now() - 3600_000).toISOString())
      .order('captured_at', { ascending: false }).limit(1).maybeSingle();
    if (data) {
      prev = { at: data.captured_at, summary: data.summary };
      const old = new Map<string, number>((data.items || []).map((i: any) => [i.url, i.sold]));
      for (const i of [...exact, ...similar, ...line]) {
        const o = old.get(i.url);
        if (o != null && i.sold != null) i.delta = i.sold - o;
      }
    }
    const tracked = [...exact, ...similar, ...line].filter((i) => i.sold != null);
    if (save && (exact.length || similar.length)) {
      const { data: last } = await db.from('ec_market_snapshots').select('captured_at').eq('q', qk)
        .order('captured_at', { ascending: false }).limit(1).maybeSingle();
      // 同一組條件一小時內只存一次，避免重新整理就多存一筆
      if (!last || Date.now() - Date.parse(last.captured_at) > 3600_000) {
        await db.from('ec_market_snapshots').insert({
          q: qk, label: q, summary,
          items: tracked.map((i) => ({ url: i.url, sold: i.sold, recent: i.recent })),
        });
      }
    }
  } catch { /* 資料表不存在時照樣回傳查詢結果 */ }
  return {
    q, at: new Date().toISOString(), rule: m.rule, relRule: m.relRule, relQuery: m.relQueries.join('、') || null, parents,
    exact, line, similar, excluded,
    sources: { yahoo: { status: y.status, total: y.total }, ruten: { status: r.status, total: r.total }, biggo: { status: b.status, total: b.total } },
    news, forum, suggest: sug, summary, prev,
  };
}

export async function history(q: string, opt: LookupOpt = {}) {
  try {
    const { data } = await adminDb().from('ec_market_snapshots').select('captured_at,summary')
      .eq('q', key(q, opt)).order('captured_at', { ascending: true }).limit(60);
    return (data || []) as { captured_at: string; summary: Summary }[];
  } catch { return []; }
}

export async function recentQueries() {
  try {
    const { data } = await adminDb().from('ec_market_snapshots').select('label,captured_at')
      .order('captured_at', { ascending: false }).limit(200);
    const seen = new Set<string>(); const out: string[] = [];
    for (const r of data || []) { const k = String(r.label); if (!seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); out.push(k); } }
    return out.slice(0, 16);
  } catch { return []; }
}
