import { lookup, googleTrends, splitKeywords, breakdown, history, recentQueries, type KeywordReport, type MItem, type TrendSeries, type Summary, type LookupOpt } from '@/lib/market';
import { sourceName } from '@/lib/forum';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const fmt = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString());
const money = (v: number | null | undefined) => (v == null ? '—' : `$${v.toLocaleString()}`);
const day = (iso: string) => new Date(iso).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' });
const dt = (iso: string) => new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const SRC: Record<string, string> = { yahoo: 'Yahoo購物中心', ruten: '露天' };
const EXAMPLES = ['舒益SOS舒緩乾癢噴霧', '理膚寶水 B5 修復霜', '理膚寶水, 雅漾, 薇姿', '神經醯胺', 'Derma Lab 杏仁酸'];
const link = (q: string, o: LookupOpt = {}) => `/market?${new URLSearchParams(Object.entries({ q, ...o }).filter(([, v]) => v) as [string, string][]).toString()}`;

function Delta({ now, before }: { now: number | null; before: number | null | undefined }) {
  if (now == null || before == null) return null;
  const d = now - before;
  if (!d) return <span className="mk-delta">持平</span>;
  return <span className={`mk-delta ${d > 0 ? 'up' : 'down'}`}>{d > 0 ? '+' : ''}{d.toLocaleString()}</span>;
}

function TrendChart({ t }: { t: TrendSeries }) {
  const W = 720, H = 220, L = 34, R = 12, T = 12, B = 26;
  const pts = t.points;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, pts.length - 1);
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const months = pts.map((p, i) => ({ i, m: p.t.slice(0, 7) })).filter((p, i, a) => i === 0 || p.m !== a[i - 1].m);
  return (
    <div className="chart-wrap">
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Google 搜尋熱度">
        {[0, 50, 100].map((v) => (
          <g key={v}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="tick" x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>
        ))}
        {months.filter((_, k) => k % 2 === 0).map((m) => (
          <text key={m.i} className="tick" x={x(m.i)} y={H - 6} textAnchor="middle">{Number(m.m.slice(5))}月</text>
        ))}
        {t.keywords.map((k, ki) => (
          <polyline key={k} fill="none" stroke={`var(--k${ki})`} strokeWidth={2} strokeLinejoin="round"
            points={pts.map((p, i) => `${x(i).toFixed(1)},${y(p.v[ki] ?? 0).toFixed(1)}`).join(' ')} />
        ))}
      </svg>
      <div className="legend">
        {t.keywords.map((k, ki) => {
          const vals = pts.map((p) => p.v[ki] ?? 0);
          const recent = vals.slice(-4).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(4, vals.length));
          return <span key={k}><span className="dot" style={{ background: `var(--k${ki})` }} />{k}　近一個月平均 {Math.round(recent)}</span>;
        })}
      </div>
      <p className="muted">Google 搜尋趨勢（台灣、近 12 個月、每週）。數值是相對熱度，100 = 這段期間最高點，不是實際搜尋次數；搜尋量太少的詞會是一條 0。</p>
    </div>
  );
}

function Figures({ r, ki, multi }: { r: KeywordReport; ki: number; multi: boolean }) {
  const s = r.summary, p = r.prev?.summary;
  const F: { v: string; l: string; now?: number | null; prev?: number | null; note?: string }[] = [
    { v: fmt(s.yahooRecent), now: s.yahooRecent, l: 'Yahoo 近期售出', prev: p?.yahooRecent },
    { v: fmt(s.yahooSold), now: s.yahooSold, l: 'Yahoo 累計售出', prev: p?.yahooSold },
    { v: fmt(s.rutenSold), now: s.rutenSold, l: '露天累計售出', prev: p?.rutenSold },
    { v: `${s.stores} 家`, l: '上架通路', note: `共 ${s.listings} 件商品` },
    { v: s.priceMin == null ? '—' : money(s.priceMin), l: '最低售價', note: s.priceMed != null ? `中位數 ${money(s.priceMed)}` : undefined },
    { v: fmt(s.news30), now: s.news30, l: '近 30 天新聞', prev: p?.news30, note: s.news365 != null ? `近一年 ${s.news365 >= 100 ? '100+' : s.news365}` : undefined },
    { v: fmt(s.forum30), now: s.forum30, l: '近 30 天論壇討論', prev: p?.forum30 },
  ];
  return (
    <div className="mk-figs">
      {F.map((f) => (
        <div className="mk-fig" key={f.l}>
          <b className="num">{f.v}</b>
          <span>{f.l}</span>
          {(f.note || (r.prev && f.prev != null)) && (
            <small>{f.note}{f.note && r.prev && f.prev != null ? '・' : ''}{r.prev && f.prev != null && <>較 {day(r.prev.at)} <Delta now={f.now ?? null} before={f.prev} /></>}</small>
          )}
        </div>
      ))}
      {multi && <i className="mk-key" style={{ background: `var(--k${ki})` }} />}
    </div>
  );
}

function ItemsTable({ items, hasPrev, limit = 20 }: { items: MItem[]; hasPrev: boolean; limit?: number }) {
  const shown = items.slice(0, limit);
  return (
    <div className="table-wrap">
      <table className="grid-table mk-table">
        <thead><tr><th>商品</th><th>價格</th><th>近期售出</th><th>累計售出</th>{hasPrev && <th>上次查詢後新增</th>}<th>評分</th></tr></thead>
        <tbody>
          {shown.map((i) => (
            <tr key={i.url}>
              <td>
                <div className="spec">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {i.image ? <img className="thumb" src={i.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="thumb img-empty" />}
                  <span>
                    <a className="spec-name mk-title" href={i.url} target="_blank" rel="noreferrer">{i.title}</a>
                    <span className="spec-sub">{i.src === 'biggo' ? i.store : `${SRC[i.src]}${i.store ? `・${i.store}` : ''}`}{i.cat ? `・${i.cat}` : ''}</span>
                  </span>
                </div>
              </td>
              <td className="num">{money(i.price)}</td>
              <td className="num">{i.src === 'yahoo' ? fmt(i.recent) : <span className="na">不公開</span>}</td>
              <td className="num">{i.src === 'biggo' ? <span className="na">不公開</span> : <b>{fmt(i.sold)}</b>}</td>
              {hasPrev && <td className="num">{i.delta == null ? <span className="na">—</span> : i.delta > 0 ? <span className="mk-delta up">+{i.delta}</span> : '0'}</td>}
              <td className="num">{i.rating ? <>{i.rating.toFixed(1)} <span className="na">（{fmt(i.reviews)}）</span></> : <span className="na">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {items.length > limit && <p className="foot mk-more">另有 {items.length - limit} 件未列出</p>}
    </div>
  );
}

function Bars({ rows, title, note }: { rows: { name: string; recent: number; sold: number; count: number }[]; title: string; note: string }) {
  if (!rows.length) return null;
  const useRecent = rows.some((r) => r.recent > 0);
  const max = Math.max(...rows.map((r) => (useRecent ? r.recent : r.sold)), 1);
  return (
    <section className="block">
      <div className="block-head"><h2>{title}</h2><p>{note}・依{useRecent ? '近期售出' : '累計售出'}</p></div>
      <ul className="mk-bars">
        {rows.map((r) => {
          const v = useRecent ? r.recent : r.sold;
          return (
            <li key={r.name}>
              <span className="mk-bar-name">{r.name}</span>
              <span className="mk-bar"><span style={{ width: `${(v / max) * 100}%` }} /></span>
              <span className="num mk-bar-v">{v.toLocaleString()}<small> 件・{r.count} 品</small></span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function StoreList({ items }: { items: MItem[] }) {
  const m = new Map<string, { name: string; count: number; min: number | null; url: string }>();
  for (const i of items) {
    const name = i.src === 'biggo' ? i.store || '其他' : SRC[i.src];
    const e = m.get(name) || { name, count: 0, min: null, url: i.url };
    e.count += 1;
    if (i.price && (e.min == null || i.price < e.min)) { e.min = i.price; e.url = i.url; }
    m.set(name, e);
  }
  const rows = Array.from(m.values()).sort((a, b) => b.count - a.count || (a.min ?? 1e9) - (b.min ?? 1e9));
  if (!rows.length) return null;
  const max = rows[0].count;
  return (
    <ul className="mk-bars">
      {rows.slice(0, 12).map((s) => (
        <li key={s.name}>
          <span className="mk-bar-name">{s.name}</span>
          <span className="mk-bar"><span style={{ width: `${(s.count / max) * 100}%` }} /></span>
          <span className="num mk-bar-v">{s.count} 件<small>・最低 <a href={s.url} target="_blank" rel="noreferrer">{money(s.min)}</a></small></span>
        </li>
      ))}
    </ul>
  );
}

function Compare({ reports }: { reports: KeywordReport[] }) {
  const rows: { l: string; f: (s: Summary) => number | null; money?: boolean }[] = [
    { l: 'Yahoo 近期售出', f: (s) => s.yahooRecent },
    { l: 'Yahoo 累計售出', f: (s) => s.yahooSold },
    { l: '露天累計售出', f: (s) => s.rutenSold },
    { l: '上架通路數', f: (s) => s.stores },
    { l: '上架商品數', f: (s) => s.listings },
    { l: '近 30 天新聞', f: (s) => s.news30 },
    { l: '近 30 天論壇討論', f: (s) => s.forum30 },
    { l: '最低售價', f: (s) => s.priceMin, money: true },
  ];
  return (
    <section className="block">
      <div className="block-head"><h2>關鍵字比較</h2><p>只計算各自的精確產品，每列最高的數字加粗</p></div>
      <div className="table-wrap">
        <table className="grid-table">
          <thead><tr><th>指標</th>{reports.map((r, i) => <th key={r.q}><span className="dot-k" style={{ background: `var(--k${i})` }} />{r.q}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => {
              const vals = reports.map((r) => row.f(r.summary));
              const max = Math.max(...vals.map((v) => v ?? -1));
              return (
                <tr key={row.l}>
                  <th>{row.l}</th>
                  {vals.map((v, i) => <td key={i} className="num">{row.money ? money(v) : v === max && (v ?? 0) > 0 ? <b>{fmt(v)}</b> : fmt(v)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function History({ rows }: { rows: { captured_at: string; summary: Summary }[] }) {
  if (rows.length < 2) return null;
  return (
    <details className="tableview">
      <summary>查詢紀錄（{rows.length} 次）</summary>
      <table>
        <thead><tr><th>時間</th><th>Yahoo 近期售出</th><th>Yahoo 累計</th><th>露天累計</th><th>上架商品</th><th>新聞 30 天</th><th>論壇 30 天</th></tr></thead>
        <tbody>
          {rows.slice().reverse().map((h) => (
            <tr key={h.captured_at}><td>{dt(h.captured_at)}</td><td>{fmt(h.summary.yahooRecent)}</td><td>{fmt(h.summary.yahooSold)}</td><td>{fmt(h.summary.rutenSold)}</td><td>{fmt(h.summary.listings)}</td><td>{fmt(h.summary.news30)}</td><td>{fmt(h.summary.forum30)}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Tune({ q, opt, r }: { q: string; opt: LookupOpt; r: KeywordReport }) {
  return (
    <details className="mk-tune" open={!!(opt.rel || opt.must || opt.exclude)}>
      <summary>調整比對條件</summary>
      <form action="/market" className="mk-tune-form">
        <input type="hidden" name="q" value={q} />
        <label>相關競品關鍵字<input name="rel" defaultValue={opt.rel || ''} placeholder={r.relQuery || '例如：乾癢 噴霧'} /></label>
        <label>精確產品還必須包含<input name="must" defaultValue={opt.must || ''} placeholder="例如：200ml" /></label>
        <label>排除含有<input name="exclude" defaultValue={opt.exclude || ''} placeholder="例如：試用 即期 空瓶" /></label>
        <button type="submit">重新查詢</button>
      </form>
      <p className="foot">多個詞用空白隔開。相關競品關鍵字留空時會自動用品名扣掉品牌的部分來找。</p>
    </details>
  );
}

function Keyword({ r, ki, multi, hist, opt }: { r: KeywordReport; ki: number; multi: boolean; hist: { captured_at: string; summary: Summary }[]; opt: LookupOpt }) {
  const exactSales = r.exact.filter((i) => i.src !== 'biggo');
  const exactListings = r.exact.filter((i) => i.src === 'biggo');
  const simSales = r.similar.filter((i) => i.src !== 'biggo');
  const fails = [
    r.sources.yahoo.status !== 200 && 'Yahoo購物中心', r.sources.ruten.status !== 200 && '露天',
    r.sources.biggo.status !== 200 && 'BigGo 各通路', r.news.status !== 200 && 'Google 新聞',
  ].filter(Boolean);
  const competitors = breakdown(r.similar, 'brand');
  const hasPrev = !!r.prev;
  return (
    <section className="mk-kw" id={`k${ki}`}>
      <div className="mk-kw-head">
        <h2 className="display">{multi && <span className="dot-k" style={{ background: `var(--k${ki})` }} />}「{r.q}」</h2>
        <span className="src">查詢時間 {dt(r.at)}{r.prev ? `・上次查詢 ${dt(r.prev.at)}` : ''}</span>
      </div>
      <p className="mk-rule"><b>精確產品</b>：{r.rule}{r.parents.length > 0 && <><br /><b>同系列</b>：系列名加上品牌{r.parents.map((p) => `「${p}」`).join('或')}</>}{r.relRule && <><br /><b>相關競品</b>：{r.relRule}（搜尋「{r.relQuery}」）</>}</p>
      {!multi && <Tune q={r.q} opt={opt} r={r} />}
      {fails.length > 0 && <p className="warn">{fails.join('、')} 這次沒有回應，數字可能偏低，稍後再查一次。</p>}

      {/* ① 精確產品 */}
      <h3 className="mk-h3">① 精確產品 <span className="count">{r.exact.length} 件</span></h3>
      <Figures r={r} ki={ki} multi={multi} />
      <History rows={hist} />
      {!r.exact.length ? (
        <p className="empty">各平台都找不到符合「{r.q}」的商品。可能是品名寫法不同，試試品牌加主要品名（例如「貝膚黛瑪 舒益 SOS」），或在「調整比對條件」放寬。</p>
      ) : (
        <>
          {!exactSales.length && (
            <p className="mk-note">這個產品沒有在 Yahoo購物中心或露天販售，所以<b>查不到銷量</b>（momo、蝦皮、酷澎不公開銷售數字）。下面是它在各通路的上架與價格；要看市場反應，可參考下方「相關競品」的銷量，以及新聞、論壇聲量。</p>
          )}
          {!!exactSales.length && (
            <section className="block">
              <div className="block-head"><h2>銷量</h2><p>Yahoo購物中心、露天公開的售出數字</p></div>
              <ItemsTable items={exactSales} hasPrev={hasPrev} />
            </section>
          )}
          <div className="split mk-split">
            <section className="block">
              <div className="block-head"><h2>在哪些通路賣</h2><p>件數與最低價</p></div>
              <StoreList items={r.exact} />
            </section>
            {!!exactListings.length && (
              <section className="block">
                <div className="block-head"><h2>各通路商品</h2><p>BigGo 比價網收錄，依價格</p></div>
                <ul className="mk-list">
                  {exactListings.slice().sort((a, b) => (a.price ?? 0) - (b.price ?? 0)).slice(0, 10).map((i) => (
                    <li key={i.url}><a href={i.url} target="_blank" rel="noreferrer">{i.title}</a><span className="src">{i.store}</span><b className="num">{money(i.price)}</b></li>
                  ))}
                </ul>
                {exactListings.length > 10 && <p className="foot">另有 {exactListings.length - 10} 件</p>}
              </section>
            )}
          </div>
        </>
      )}

      {/* ② 同系列 */}
      {!!r.line.length && (
        <>
          <h3 className="mk-h3">② 同品牌／同系列其他產品 <span className="count">{r.line.length} 件</span></h3>
          <ItemsTable items={r.line} hasPrev={hasPrev} limit={10} />
        </>
      )}

      {/* ③ 相關競品 */}
      {r.relRule && (
        <>
          <h3 className="mk-h3">③ 相關競品 <span className="count">{r.similar.length} 件</span></h3>
          {r.similar.length ? (
            <>
              <p className="mk-note">競品合計：Yahoo 近期售出 <b className="num">{fmt(r.summary.simRecent)}</b>、累計售出（Yahoo＋露天）<b className="num">{fmt(r.summary.simSold)}</b>。</p>
              <div className="split mk-split">
                <Bars rows={competitors} title="競品品牌排行" note="Yahoo購物中心" />
                <section className="block">
                  <div className="block-head"><h2>競品在哪些通路</h2><p>件數與最低價</p></div>
                  <StoreList items={r.similar} />
                </section>
              </div>
              {!!simSales.length && <ItemsTable items={simSales} hasPrev={hasPrev} limit={15} />}
            </>
          ) : <p className="empty">找不到符合條件的競品，可以在「調整比對條件」換一個相關競品關鍵字（例如只寫產品類型「乾癢 噴霧」）。</p>}
        </>
      )}
      {r.excluded > 0 && <p className="foot">另有 {r.excluded} 件搜尋結果和這個產品無關（例如只有「噴霧」兩字相同），已排除不計。</p>}

      <div className="split mk-split">
        <section className="block">
          <div className="block-head"><h2>最新新聞</h2><p>Google 新聞，近一年</p></div>
          {r.news.latest.length ? (
            <ul className="news">{r.news.latest.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a><span className="src">{x.source}・{day(x.at)}</span></li>)}</ul>
          ) : <p className="empty">近一年沒有相關新聞。</p>}
        </section>
        <section className="block">
          <div className="block-head"><h2>論壇討論</h2><p>本站收集的 PTT、Dcard、Threads 等貼文，近 30 天</p></div>
          {r.forum.latest.length ? (
            <ul className="news">{r.forum.latest.map((x: any) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a><span className="src">{sourceName(x.source)}{x.posted_at ? `・${day(x.posted_at)}` : ''}</span></li>)}</ul>
          ) : <p className="empty">近 30 天本站收集的論壇貼文沒有提到這個產品。</p>}
        </section>
      </div>
      {!!r.suggest.length && (
        <section className="block">
          <div className="block-head"><h2>大家也在搜</h2><p>Google 搜尋建議，點一下就能查</p></div>
          <div className="mk-chips">{r.suggest.map((s) => <a key={s} href={link(s)}>{s}</a>)}</div>
        </section>
      )}
    </section>
  );
}

export default async function Market({ searchParams }: { searchParams: { q?: string; rel?: string; must?: string; exclude?: string } }) {
  const kws = splitKeywords(searchParams.q || '');
  const multi = kws.length > 1;
  const opt: LookupOpt = multi ? {} : { rel: (searchParams.rel || '').trim(), must: (searchParams.must || '').trim(), exclude: (searchParams.exclude || '').trim() };
  let reports: KeywordReport[] = [];
  let trends: Awaited<ReturnType<typeof googleTrends>> = { status: 0, data: null };
  let crash = '';
  if (kws.length) {
    try {
      [reports, trends] = await Promise.all([Promise.all(kws.map((k) => lookup(k, opt))), googleTrends(kws)]);
    } catch (e: any) { crash = String(e?.message || e).slice(0, 300); }
  }
  const [hists, recent] = await Promise.all([Promise.all(kws.map((k) => history(k, opt))), recentQueries()]);

  return (
    <main className="page mk">
      <section className="search-head">
        <h1 className="display">市場熱度</h1>
        <p className="lede">輸入完整品名查單一產品的銷量、上架通路與價格，並自動分出同系列產品和相關競品；輸入品牌或成分則看整體熱度。用逗號分隔可同時比較 3 個。</p>
        <form action="/market" className="mk-form" role="search">
          <input name="q" type="search" defaultValue={searchParams.q || ''} placeholder="例如：舒益SOS舒緩乾癢噴霧，或 理膚寶水, 雅漾, 薇姿" aria-label="產品或關鍵字" />
          <button type="submit">查詢</button>
        </form>
        <div className="mk-chips small">
          <span className="na">{recent.length ? '最近查過：' : '試試看：'}</span>
          {(recent.length ? recent : EXAMPLES).map((s) => <a key={s} href={link(s)}>{s}</a>)}
        </div>
        {crash && <p className="warn">查詢時發生錯誤：{crash}</p>}
      </section>

      {reports.length > 0 && (
        <>
          {multi && <Compare reports={reports} />}
          <section className="block">
            <div className="block-head"><h2>Google 搜尋熱度</h2><p>近 12 個月</p></div>
            {trends.data && trends.data.points.some((p) => p.v.some((v) => v > 0)) ? <TrendChart t={trends.data} /> : trends.data ? (
              <p className="empty">Google 搜尋量太少，Google Trends 沒有這個詞的資料；完整品名通常查不到，可以改查品牌或產品類型（例如「乾癢噴霧」）。</p>
            ) : (
              <p className="empty">Google 搜尋趨勢這次限制查詢次數（{trends.status || '無回應'}），暫時拿不到；可直接到 <a href={`https://trends.google.com/trends/explore?geo=TW&q=${encodeURIComponent(kws.join(','))}`} target="_blank" rel="noreferrer">Google Trends</a> 看。</p>
            )}
          </section>
          {reports.map((r, i) => <Keyword key={r.q} r={r} ki={i} multi={multi} hist={hists[i]} opt={opt} />)}
          <footer className="foot mk-foot">
            資料說明：銷量只來自 Yahoo購物中心（近期售出、累計售出；Yahoo 未公開「近期」的統計區間）與露天拍賣（累計售出）公開顯示的數字，不是全市場銷量；momo、蝦皮、酷澎不對外公開銷售數字，只能看到上架與價格（經 BigGo 比價網）。各平台搜尋是模糊比對，本頁再依標題分成精確產品、同系列、相關競品，其餘排除。同一組條件每次查詢都會存一筆紀錄，「上次查詢後新增」＝這段期間實際多賣出的件數。
          </footer>
        </>
      )}
    </main>
  );
}
