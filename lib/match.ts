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
  relQuery: string | null; // 找相關競品用的搜尋字
  rule: string;
  relRule: string | null;
  classify(title: string): Group | null;
};

export function makeMatcher(q: string, opt: { must?: string; exclude?: string; rel?: string } = {}): Matcher {
  const toks = tokenize(q);
  // 短詞（英數、4 字以內中文）一定要出現；長中文詞拆成兩字一組，符合 75% 即可（容許「修護／修復」這類差一字）
  const must = toks.filter((t) => t.kind === 'lat' || t.n.length <= 4).map((t) => t.n);
  const longs = toks.filter((t) => t.kind === 'cjk' && t.n.length > 4);
  const longUnits = longs.flatMap((t) => bigrams(t.n));
  const extra = words(opt.must);
  const exclude = words(opt.exclude);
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
  const rule = `標題須包含${quote([...shortRaw, ...words(opt.must)])}${longRaw.length ? `${shortRaw.length || extra.length ? '，且' : '須符合'}${quote(longRaw)}的字詞 75% 以上` : ''}${exclude.length ? `；排除${quote(exclude)}` : ''}`;
  const relRule = useRel
    ? `標題包含${quote(relParts)}的其他商品`
    : autoRel ? `不是${quote([first!.raw])}、但標題與${quote([desc.map((t) => t.raw).join(' ')])}的字詞符合一半以上` : null;

  return {
    brand,
    terms: toks.map((t) => t.raw),
    relQuery: useRel ? (opt.rel || '').trim() : autoRel ? desc.map((t) => t.raw).join(' ') : null,
    rule,
    relRule,
    classify(title: string) {
      const t = norm(title);
      if (exclude.some((w) => t.includes(w))) return null;
      if (exactOk(t)) return 'exact';
      if (brand && t.includes(brand)) return 'line';
      if (relOk(t)) return 'similar';
      return null;
    },
  };
}
