import { lookup, googleTrends, splitKeywords, breakdown, history, recentQueries, type KeywordReport, type MItem, type TrendSeries, type Summary } from '@/lib/market';
import { sourceName } from '@/lib/forum';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const fmt = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString());
const day = (iso: string) => new Date(iso).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' });
const dt = (iso: string) => new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const SRC: Record<string, string> = { yahoo: 'Yahoo購物中心', ruten: '露天' };
const EXAMPLES = ['B5 修復霜', '理膚寶水, 雅漾, 薇姿', '神經醯胺', '杏仁酸', '碧歐斯', 'Derma Lab'];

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
      <p className="muted">Google 搜尋趨勢（台灣、近 12 個月、每週）。數值是相對熱度，100 = 這段期間最高點，不是實際搜尋次數。</p>
    </div>
  );
}

function Figures({ r, ki, multi }: { r: KeywordReport; ki: number; multi: boolean }) {
  const s = r.summary, p = r.prev?.summary;
  const F: { v: number | null; l: string; prev?: number | null; note?: string }[] = [
    { v: s.yahooRecent, l: 'Yahoo 近期售出', prev: p?.yahooRecent, note: '熱銷前 60 件加總' },
    { v: s.yahooSold, l: 'Yahoo 累計售出', prev: p?.yahooSold },
    { v: s.rutenSold, l: '露天累計售出', prev: p?.rutenSold },
    { v: s.listings, l: '各通路上架商品數', prev: p?.listings },
    { v: s.news30, l: '近 30 天新聞', prev: p?.news30, note: s.news7 != null ? `其中近 7 天 ${s.news7} 則` : undefined },
    { v: s.forum30, l: '近 30 天論壇討論', prev: p?.forum30 },
  ];
  return (
    <div className="mk-figs">
      {F.map((f) => (
        <div className="mk-fig" key={f.l}>
          <b className="num">{fmt(f.v)}{f.v === 100 && f.l.includes('新聞') ? '+' : ''}</b>
          <span>{f.l}</span>
          {(f.note || r.prev) && (
            <small>{f.note}{f.note && r.prev && f.prev != null ? '・' : ''}{r.prev && f.prev != null && <>較 {day(r.prev.at)} <Delta now={f.v} before={f.prev} /></>}</small>
          )}
        </div>
      ))}
      {multi && <i className="mk-key" style={{ background: `var(--k${ki})` }} />}
    </div>
  );
}

function ItemsTable({ items, hasPrev }: { items: MItem[]; hasPrev: boolean }) {
  return (
    <div className="table-wrap">
      <table className="grid-table mk-table">
        <thead><tr><th>商品</th><th>價格</th><th>近期售出</th><th>累計售出</th>{hasPrev && <th>上次查詢後新增</th>}<th>評分</th></tr></thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.url}>
              <td>
                <div className="spec">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {i.image ? <img className="thumb" src={i.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="thumb img-empty" />}
                  <span>
                    <a className="spec-name mk-title" href={i.url} target="_blank" rel="noreferrer">{i.title}</a>
                    <span className="spec-sub">{SRC[i.src]}{i.store ? `・${i.store}` : ''}{i.cat ? `・${i.cat}` : ''}</span>
                  </span>
                </div>
              </td>
              <td className="num">{i.price ? `$${i.price.toLocaleString()}` : '—'}</td>
              <td className="num">{i.src === 'yahoo' ? fmt(i.recent) : <span className="na">不提供</span>}</td>
              <td className="num"><b>{fmt(i.sold)}</b></td>
              {hasPrev && <td className="num">{i.delta == null ? <span className="na">—</span> : i.delta > 0 ? <span className="mk-delta up">+{i.delta}</span> : '0'}</td>}
              <td className="num">{i.rating ? <>{i.rating.toFixed(1)} <span className="na">（{fmt(i.reviews)}）</span></> : <span className="na">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ rows, title, note }: { rows: { name: string; recent: number; sold: number; count: number }[]; title: string; note: string }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.recent || r.sold), 1);
  const useRecent = rows.some((r) => r.recent > 0);
  return (
    <section className="block">
      <div className="block-head"><h2>{title}</h2><p>{note}</p></div>
      <ul className="mk-bars">
        {rows.map((r) => {
          const v = useRecent ? r.recent : r.sold;
          return (
            <li key={r.name}>
              <a href={`/market?q=${encodeURIComponent(r.name)}`} className="mk-bar-name">{r.name}</a>
              <span className="mk-bar"><span style={{ width: `${(v / max) * 100}%` }} /></span>
              <span className="num mk-bar-v">{v.toLocaleString()}<small> 件・{r.count} 品</small></span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Compare({ reports }: { reports: KeywordReport[] }) {
  const rows: { l: string; f: (s: Summary) => number | null; money?: boolean }[] = [
    { l: 'Yahoo 近期售出', f: (s) => s.yahooRecent },
    { l: 'Yahoo 累計售出', f: (s) => s.yahooSold },
    { l: '露天累計售出', f: (s) => s.rutenSold },
    { l: '各通路上架商品數', f: (s) => s.listings },
    { l: '近 30 天新聞', f: (s) => s.news30 },
    { l: '近 30 天論壇討論', f: (s) => s.forum30 },
    { l: '平均售價', f: (s) => s.avgPrice, money: true },
  ];
  return (
    <section className="block">
      <div className="block-head"><h2>關鍵字比較</h2><p>每列最高的數字加粗</p></div>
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
                  {vals.map((v, i) => <td key={i} className="num">{v === max && !row.money && (v ?? 0) > 0 ? <b>{fmt(v)}</b> : <>{row.money && v ? '$' : ''}{fmt(v)}</>}</td>)}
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
        <thead><tr><th>時間</th><th>Yahoo 近期售出</th><th>Yahoo 累計</th><th>露天累計</th><th>上架數</th><th>新聞 30 天</th><th>論壇 30 天</th></tr></thead>
        <tbody>
          {rows.slice().reverse().map((h) => (
            <tr key={h.captured_at}><td>{dt(h.captured_at)}</td><td>{fmt(h.summary.yahooRecent)}</td><td>{fmt(h.summary.yahooSold)}</td><td>{fmt(h.summary.rutenSold)}</td><td>{fmt(h.summary.listings)}</td><td>{fmt(h.summary.news30)}</td><td>{fmt(h.summary.forum30)}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Keyword({ r, ki, multi, hist }: { r: KeywordReport; ki: number; multi: boolean; hist: { captured_at: string; summary: Summary }[] }) {
  const items = [...r.yahoo.items, ...r.ruten.items]
    .sort((a, b) => (b.recent ?? -1) - (a.recent ?? -1) || (b.sold ?? 0) - (a.sold ?? 0));
  const yahooTop = r.yahoo.items.slice().sort((a, b) => (b.recent ?? 0) - (a.recent ?? 0) || (b.sold ?? 0) - (a.sold ?? 0)).slice(0, 15);
  const rutenTop = r.ruten.items.slice().sort((a, b) => (b.sold ?? 0) - (a.sold ?? 0)).slice(0, 10);
  const fails = [
    r.yahoo.status !== 200 && 'Yahoo購物中心', r.ruten.status !== 200 && '露天',
    r.stores.status !== 200 && '各通路上架數', r.news.status !== 200 && 'Google 新聞',
  ].filter(Boolean);
  const brands = breakdown(r.yahoo.items, 'brand');
  const cats = breakdown(r.yahoo.items, 'cat');
  return (
    <section className="mk-kw" id={`k${ki}`}>
      <div className="mk-kw-head">
        <h2 className="display">{multi && <span className="dot-k" style={{ background: `var(--k${ki})` }} />}「{r.q}」</h2>
        <span className="src">查詢時間 {dt(r.at)}{r.prev ? `・上次查詢 ${dt(r.prev.at)}` : '・第一次查詢，下次再查就能看到銷量變化'}</span>
      </div>
      {fails.length > 0 && <p className="warn">{fails.join('、')} 這次沒有回應，數字可能偏低，稍後再查一次。</p>}
      <Figures r={r} ki={ki} multi={multi} />
      <History rows={hist} />

      <div className="split mk-split">
        <Bars rows={brands} title="品牌銷量排行" note="同關鍵字下各品牌（Yahoo 熱銷前 60 件）" />
        <Bars rows={cats} title="品類分布" note="類似產品落在哪些品類" />
      </div>

      {!!yahooTop.length && (
        <section className="block">
          <div className="block-head"><h2>Yahoo購物中心 熱銷商品</h2><p>共 {fmt(r.yahoo.total)} 件相關商品，依近期售出排序</p></div>
          <ItemsTable items={yahooTop} hasPrev={!!r.prev} />
        </section>
      )}
      {!!rutenTop.length && (
        <section className="block">
          <div className="block-head"><h2>露天拍賣 銷量最高</h2><p>共 {fmt(r.ruten.total)} 件相關商品，取相關度前 40 件依累計售出排序</p></div>
          <ItemsTable items={rutenTop} hasPrev={!!r.prev} />
        </section>
      )}
      {!items.length && <p className="empty">Yahoo購物中心和露天都找不到「{r.q}」的商品，試試更短或更常見的說法。</p>}

      <div className="split mk-split">
        {!!r.stores.stores.length && (
          <section className="block">
            <div className="block-head"><h2>各通路上架數</h2><p>BigGo 比價網收錄的商品數</p></div>
            <ul className="mk-bars">
              {r.stores.stores.slice(0, 8).map((s) => (
                <li key={s.name}>
                  <span className="mk-bar-name">{s.name}</span>
                  <span className="mk-bar"><span style={{ width: `${(s.count / r.stores.stores[0].count) * 100}%` }} /></span>
                  <span className="num mk-bar-v">{s.count.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!!r.suggest.length && (
          <section className="block">
            <div className="block-head"><h2>大家也在搜</h2><p>Google 搜尋建議，點一下就能查</p></div>
            <div className="mk-chips">
              {r.suggest.map((s) => <a key={s} href={`/market?q=${encodeURIComponent(s)}`}>{s}</a>)}
            </div>
          </section>
        )}
      </div>

      <div className="split mk-split">
        <section className="block">
          <div className="block-head"><h2>近期新聞</h2><p>Google 新聞</p></div>
          {r.news.latest.length ? (
            <ul className="news">{r.news.latest.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a><span className="src">{x.source}・{day(x.at)}</span></li>)}</ul>
          ) : <p className="empty">近 30 天沒有相關新聞。</p>}
        </section>
        <section className="block">
          <div className="block-head"><h2>論壇討論</h2><p>本站收集的 PTT、Dcard、Threads 等貼文</p></div>
          {r.forum.latest.length ? (
            <ul className="news">{r.forum.latest.map((x: any) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a><span className="src">{sourceName(x.source)}{x.posted_at ? `・${day(x.posted_at)}` : ''}</span></li>)}</ul>
          ) : <p className="empty">近 30 天本站收集的論壇貼文沒有提到這個關鍵字。</p>}
        </section>
      </div>
    </section>
  );
}

export default async function Market({ searchParams }: { searchParams: { q?: string } }) {
  const kws = splitKeywords(searchParams.q || '');
  const multi = kws.length > 1;
  let reports: KeywordReport[] = [];
  let trends: Awaited<ReturnType<typeof googleTrends>> = { status: 0, data: null };
  let crash = '';
  if (kws.length) {
    try {
      [reports, trends] = await Promise.all([Promise.all(kws.map((k) => lookup(k))), googleTrends(kws)]);
    } catch (e: any) { crash = String(e?.message || e).slice(0, 300); }
  }
  const [hists, recent] = await Promise.all([Promise.all(kws.map((k) => history(k))), recentQueries()]);

  return (
    <main className="page mk">
      <section className="search-head">
        <h1 className="display">市場熱度</h1>
        <p className="lede">查一個產品或關鍵字在台灣賣得多好、討論多熱：實際售出件數、品牌與品類排行、各通路上架數、新聞與論壇聲量。用逗號分隔可同時比較 3 個關鍵字。</p>
        <form action="/market" className="mk-form" role="search">
          <input name="q" type="search" defaultValue={searchParams.q || ''} placeholder="例如：B5 修復霜，或 理膚寶水, 雅漾, 薇姿" aria-label="關鍵字" />
          <button type="submit">查詢</button>
        </form>
        <div className="mk-chips small">
          <span className="na">{recent.length ? '最近查過：' : '試試看：'}</span>
          {(recent.length ? recent : EXAMPLES).map((s) => <a key={s} href={`/market?q=${encodeURIComponent(s)}`}>{s}</a>)}
        </div>
        {crash && <p className="warn">查詢時發生錯誤：{crash}</p>}
      </section>

      {reports.length > 0 && (
        <>
          {multi && <Compare reports={reports} />}
          <section className="block">
            <div className="block-head"><h2>Google 搜尋熱度</h2><p>近 12 個月</p></div>
            {trends.data ? <TrendChart t={trends.data} /> : (
              <p className="empty">Google 搜尋趨勢這次限制查詢次數（{trends.status || '無回應'}），暫時拿不到；可直接到 <a href={`https://trends.google.com/trends/explore?geo=TW&q=${encodeURIComponent(kws.join(','))}`} target="_blank" rel="noreferrer">Google Trends</a> 看。</p>
            )}
          </section>
          {reports.map((r, i) => <Keyword key={r.q} r={r} ki={i} multi={multi} hist={hists[i]} />)}
          <footer className="foot mk-foot">
            資料說明：銷量來自 Yahoo購物中心（近期售出、累計售出，Yahoo 未公開「近期」的統計區間）與露天拍賣（累計售出）公開顯示的數字，只涵蓋這兩個平台，不是全市場銷量；momo、蝦皮、酷澎不對外公開銷售數字。同一關鍵字每次查詢都會存一筆紀錄，「上次查詢後新增」＝這段期間實際多賣出的件數。
          </footer>
        </>
      )}
    </main>
  );
}
