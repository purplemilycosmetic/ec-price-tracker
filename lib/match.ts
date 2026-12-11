// 市場熱度的商品比對：把搜尋結果分成「精確產品」「同系列」「相關競品」，其餘排除
// 各平台搜尋都是模糊比對（例如搜「舒益SOS舒緩乾癢噴霧」會跑出一般保濕噴霧），所以這裡用標題再篩一次。
// tsconfig 目標較舊，Unicode 屬性的正規式用 new RegExp 建立
const PUNCT = new RegExp('[\\s\\p{P}\\p{S}_]+', 'gu');
const HAN = new RegExp('\\p{Script=Han}', 'u');
const TOKEN = new RegExp("[A-Za-z0-9][A-Za-z0-9.+\\-']*|\\p{Script=Han}+", 'gu');
// 常見同義寫法統一（例如「修護霜」＝「修復霜」）
const SYN: [RegExp, string][] = [[/修護/g, '修復'], [/妝前乳/g, '飾底乳'], [/化粧/g, '化妝']];
export const norm = (s: string) => SYN.reduce((t, [a, b]) => t.replace(a, b), s.normalize('NFKC').toLowerCase().replace(PUNCT, ''));

type Tok = { raw: string; n: string; kind: 'lat' | 'cjk' };

export function tokenize(q: string): Tok[] {
  const out: Tok[] = [];
  for (const m of Array.from(q.normalize('NFKC').matchAll(TOKEN))) {
    const raw = m[0].replace(/[.+\-']+$/, '');
    const n = norm(raw);
    if (!n) continue;
    const kind = HAN.test(raw) ? 'cjk' : 'lat';
    if (kind === 'lat' && n.length < 2 && !/\d/.test(n)) continue;
    if (!out.some((t) => t.n === n)) out.push({ raw, n, kind });
  }
  return out;
}

const bigrams = (s: string) => (s.length <= 2 ? [s] : Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)));
const coverage = (units: string[], t: string) => (units.length ? units.filter((u) => t.includes(u)).length / units.length : 1);
const words = (s?: string) => (s || '').split(/[\s,，、]+/).map(norm).filter(Boolean);
const quote = (xs: string[]) => xs.map((x) => `「${x}」`).join('');

export type Group = 'exact' | 'line' | 'similar';
export type Matcher = {
  brand: string | null;
  terms: string[]; // 新聞、論壇用的關鍵詞（原始寫法）
  relQueries: string[]; // 找相關競品用的搜尋字（完整描述＋產品類型核心詞）
  relQuery: string | null;
  rule: string;
  relRule: string | null;
  brandRaw: string | null;
  classify(title: string, parents?: string[]): Group | null;
};

// 美妝網站預設排除寵物用品（例如寵物乾癢噴霧），查詢本身提到寵物時不排除
const PET = ['寵物', '犬', '狗', '貓', '毛孩'];

// 從精確產品的標題學出「上層品牌」：例如舒益的標題幾乎都寫「貝膚黛瑪」「BIODERMA」
// 同系列必須同時出現系列名和上層品牌，避免「威舒益」益生菌這類只是字面相同的商品
export function learnParents(titles: string[], brand: string | null, q: string): string[] {
  if (!brand || titles.length < 2) return [];
  const qn = norm(q);
  const cnt = new Map<string, number>();
  for (const title of titles) {
    const t = norm(title);
    const seen = new Set<string>();
    // 英文字（例如 bioderma）
    for (const m of Array.from(title.normalize('NFKC').matchAll(/[A-Za-z]{3,}/g))) {
      const w = m[0].toLowerCase();
      if (!qn.includes(w) && !/^(ml|pcs|the|and|for|plus|new)$/.test(w)) seen.add(w);
    }
    // 系列名前面的 2–4 個中文字（例如「貝膚黛瑪舒益」→ 貝膚黛瑪）
    const i = t.indexOf(brand);
    if (i > 0) {
      const pre = t.slice(Math.max(0, i - 4), i);
      for (const len of [4, 3, 2]) {
        const w = pre.slice(-len);
        if (w.length === len && HAN.test(w) && !qn.includes(w)) { seen.add(w); break; }
      }
    }
    seen.forEach((w) => cnt.set(w, (cnt.get(w) || 0) + 1));
  }
  return Array.from(cnt.entries()).filter(([, c]) => c / titles.length >= 0.4).sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 3);
}

export function makeMatcher(q: string, opt: { must?: string; exclude?: string; rel?: string } = {}): Matcher {
  const toks = tokenize(q);
  // 短詞（英數、4 字以內中文）一定要出現；長中文詞拆成兩字一組，符合 75% 即可（容許「修護／修復」這類差一字）
  const must = toks.filter((t) => t.kind === 'lat' || t.n.length <= 4).map((t) => t.n);
  const longs = toks.filter((t) => t.kind === 'cjk' && t.n.length > 4);
  const longUnits = longs.flatMap((t) => bigrams(t.n));
  const extra = words(opt.must);
  const exclude = [...words(opt.exclude), ...PET.filter((w) => !q.includes(w))];
  // 第一個短詞視為品牌／系列（例如「舒益」「理膚寶水」）；只有一個詞時不分品牌
  const first = toks[0];
  const brand = toks.length > 1 && first && (first.kind === 'lat' || first.n.length <= 4) ? first.n : null;
  const desc = toks.filter((t) => t.n !== brand);
  const descUnits = desc.flatMap((t) => (t.kind === 'lat' ? [t.n] : bigrams(t.n)));
  const relParts = words(opt.rel);
  const useRel = relParts.length > 0;
  const autoRel = !useRel && brand && descUnits.length >= 2;

  const exactOk = (t: string) =>
    [...must, ...extra].every((w) => t.includes(w)) && coverage(longUnits, t) >= 0.75;
  const relOk = (t: string) =>
    useRel
      ? relParts.every((p) => (p.length > 4 ? coverage(bigrams(p), t) >= 0.75 : t.includes(p)))
      : autoRel ? coverage(descUnits, t) >= 0.5 : false;

  const shortRaw = toks.filter((t) => t.kind === 'lat' || t.n.length <= 4).map((t) => t.raw);
  const longRaw = longs.map((t) => t.raw);
  const userEx = words(opt.exclude);
  const rule = `標題須包含${quote([...shortRaw, ...words(opt.must)])}${longRaw.length ? `${shortRaw.length || extra.length ? '，且' : '須符合'}${quote(longRaw)}的字詞 75% 以上` : ''}${userEx.length ? `；排除${quote(userEx)}` : ''}`;
  // 產品類型核心詞：最後一個中文詞的最後 4 個字（例如「舒緩乾癢噴霧」→「乾癢噴霧」、「修復霜」）
  const lastCjk = desc.filter((t) => t.kind === 'cjk').pop();
  const core = lastCjk ? lastCjk.raw.slice(-4) : null;
  const descQ = desc.map((t) => t.raw).join(' ');
  const relQueries = useRel ? [(opt.rel || '').trim()] : autoRel ? Array.from(new Set([descQ, core].filter((x): x is string => !!x && x.length >= 2))) : [];
  const relRule = useRel
    ? `標題包含${quote(relParts)}的其他商品`
    : autoRel ? `不是${quote([first!.raw])}、但標題與${quote([desc.map((t) => t.raw).join(' ')])}的字詞符合一半以上` : null;

  return {
    brand,
    terms: toks.map((t) => t.raw),
    relQueries,
    relQuery: relQueries[0] || null,
    rule,
    relRule,
    brandRaw: brand ? first!.raw : null,
    classify(title: string, parents: string[] = []) {
      const t = norm(title);
      if (exclude.some((w) => t.includes(w))) return null;
      if (exactOk(t)) return 'exact';
      if (brand && t.includes(brand) && (!parents.length || parents.some((p) => t.includes(p)))) return 'line';
      if (relOk(t)) return 'similar';
      return null;
    },
  };
}
