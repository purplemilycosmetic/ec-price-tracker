// 市場熱度：查關鍵字的實際銷量訊號與聲量
// - Yahoo購物中心：搜尋結果每件商品附「近期售出」「累計售出」「評分」「評論數」（依熱銷排序）
// - 露天拍賣：公開 API 提供每件商品累計售出數量
// - BigGo：各通路上架商品數（含蝦皮、momo、酷澎）——上架越多代表賣家越看好
// - Google 新聞：近 7／30 天新聞則數
// - 本站論壇資料（PTT、Dcard、Threads…）：近 30 天討論則數
// - Google 搜尋建議：相關關鍵字；Google 搜尋趨勢：盡量取得，常被限流時略過
// momo、蝦皮、酷澎本身不對伺服器公開銷售數字，所以無法直接查。
import { adminDb } from './db';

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
  src: 'yahoo' | 'ruten';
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

// ---------- BigGo 各通路上架數 ----------
export async function storeCounts(q: string): Promise<{ status: number; stores: { name: string; count: number }[] }> {
  const url = `https://biggo.com.tw/s/${encodeURIComponent(q)}/`;
  let r = await get(url, 12000, { Accept: 'text/html' });
  if (r.status !== 200 || !/CustomStore_store-name/.test(r.text)) {
    r = await get(`https://r.jina.ai/${url}`, 20000, { 'X-Return-Format': 'html' });
  }
  const stores: { name: string; count: number }[] = [];
  for (const m of Array.from(r.text.matchAll(/CustomStore_store-name[^"]*">([^<]+?)\s*\((\d+)\)<\/span>/g))) {
    const name = decode(m[1]).trim();
    if (!stores.some((s) => s.name === name)) stores.push({ name, count: Number(m[2]) });
  }
  stores.sort((a, b) => b.count - a.count);
  return { status: stores.length ? 200 : r.status || 0, stores };
}

// ---------- Google 新聞則數 ----------
export async function newsCount(q: string) {
  const r = await get(`https://news.google.com/rss/search?q=${encodeURIComponent(`"${q}" when:1y`)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`, 12000);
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

// ---------- 本站論壇資料 ----------
export async function forumCount(q: string) {
  const db = adminDb();
  const since = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  const like = `%${q.replace(/[%_,()]/g, ' ').trim()}%`;
  const { data, error } = await db.from('ec_forum_posts').select('url,source,title,pushes,posted_at,last_seen')
    .or(`title.ilike.${like},excerpt.ilike.${like}`).gte('last_seen', since)
    .order('posted_at', { ascending: false, nullsFirst: false }).limit(200);
  if (error) return { status: 500, d30: null, latest: [] as any[] };
  return { status: 200, d30: data?.length ?? 0, latest: (data || []).slice(0, 6) };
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
export type KeywordReport = {
  q: string;
  at: string;
  yahoo: Src<MItem>;
  ruten: Src<MItem>;
  stores: { status: number; stores: { name: string; count: number }[] };
  news: Awaited<ReturnType<typeof newsCount>>;
  forum: Awaited<ReturnType<typeof forumCount>>;
  suggest: string[];
  summary: Summary;
  prev: { at: string; summary: Summary } | null;
};
export type Summary = {
  yahooRecent: number; yahooSold: number; rutenSold: number;
  listings: number | null; news30: number | null; news7: number | null; news365?: number | null; forum30: number | null;
  avgPrice: number | null;
};
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b || 0), 0);

export function summarize(r: Omit<KeywordReport, 'summary' | 'prev'>): Summary {
  const prices = [...r.yahoo.items, ...r.ruten.items].map((i) => i.price).filter((p): p is number => !!p);
  const storeTotal = r.stores.stores.length ? sum(r.stores.stores.map((s) => s.count)) : null;
  return {
    yahooRecent: sum(r.yahoo.items.map((i) => i.recent)),
    yahooSold: sum(r.yahoo.items.map((i) => i.sold)),
    rutenSold: sum(r.ruten.items.map((i) => i.sold)),
    listings: storeTotal ?? (r.yahoo.total ?? 0) + (r.ruten.total ?? 0),
    news30: r.news.d30, news7: r.news.d7, news365: r.news.d365, forum30: r.forum.d30,
    avgPrice: prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : null,
  };
}

// 依品牌／品類加總（Yahoo 有品牌與品類欄位）
export function breakdown(items: MItem[], key: 'brand' | 'cat') {
  const m = new Map<string, { name: string; recent: number; sold: number; count: number }>();
  for (const i of items) {
    const k = (i[key] || '').trim();
    if (!k) continue;
    const e = m.get(k) || { name: k, recent: 0, sold: 0, count: 0 };
    e.recent += i.recent || 0; e.sold += i.sold || 0; e.count += 1;
    m.set(k, e);
  }
  return Array.from(m.values()).sort((a, b) => b.recent - a.recent || b.sold - a.sold).slice(0, 10);
}

export const splitKeywords = (q: string) =>
  Array.from(new Set(q.split(/[,，、|｜]|\s+vs\.?\s+/i).map((s) => s.trim().slice(0, 40)).filter(Boolean))).slice(0, 3);

export async function lookup(q: string, save = true): Promise<KeywordReport> {
  const [yahoo, rt, stores, news, forum, sug] = await Promise.all([
    yahooMall(q), ruten(q), storeCounts(q), newsCount(q), forumCount(q), suggest(q),
  ]);
  const base = { q, at: new Date().toISOString(), yahoo, ruten: rt, stores, news, forum, suggest: sug };
  const summary = summarize(base);
  const db = adminDb();
  // 上一次的查詢：用來算「累計售出」的增加量（= 這段期間實際賣出的件數）
  let prev: KeywordReport['prev'] = null;
  try {
    const { data } = await db.from('ec_market_snapshots').select('captured_at,summary,items')
      .eq('q', q.toLowerCase()).lt('captured_at', new Date(Date.now() - 3600_000).toISOString())
      .order('captured_at', { ascending: false }).limit(1).maybeSingle();
    if (data) {
      prev = { at: data.captured_at, summary: data.summary };
      const old = new Map<string, number>((data.items || []).map((i: any) => [i.url, i.sold]));
      for (const i of [...yahoo.items, ...rt.items]) {
        const o = old.get(i.url);
        if (o != null && i.sold != null) i.delta = i.sold - o;
      }
    }
    if (save && (yahoo.items.length || rt.items.length)) {
      const { data: last } = await db.from('ec_market_snapshots').select('captured_at').eq('q', q.toLowerCase())
        .order('captured_at', { ascending: false }).limit(1).maybeSingle();
      // 同一個關鍵字一小時內只存一次，避免重新整理就多存一筆
      if (!last || Date.now() - Date.parse(last.captured_at) > 3600_000) {
        await db.from('ec_market_snapshots').insert({
          q: q.toLowerCase(), label: q, summary,
          items: [...yahoo.items, ...rt.items].map((i) => ({ url: i.url, sold: i.sold, recent: i.recent })),
        });
      }
    }
  } catch { /* 資料表不存在時照樣回傳查詢結果 */ }
  return { ...base, summary, prev };
}

export async function history(q: string) {
  try {
    const { data } = await adminDb().from('ec_market_snapshots').select('captured_at,summary')
      .eq('q', q.toLowerCase()).order('captured_at', { ascending: true }).limit(60);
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
