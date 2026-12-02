import { adminDb, todayTaipei } from '@/lib/db';
import { CATEGORIES, STATUS_LABEL, RESULT_LABEL, type TrendReport, type TrendItem } from '@/lib/trends';

export const dynamic = 'force-dynamic';

const W = ['日', '一', '二', '三', '四', '五', '六'];
const isUrl = (u?: string | null) => !!u && /^https?:\/\//i.test(u);
const dayLabel = (d: string) => {
  const t = new Date(d + 'T00:00:00+08:00');
  return { md: `${t.getMonth() + 1}/${t.getDate()}`, wd: W[t.getDay()] };
};

function Item({ it }: { it: TrendItem }) {
  const st = it.status || 'verified';
  const tags = [it.region, it.date, ...(it.tags || [])].filter(Boolean) as string[];
  return (
    <article className={`item ${st === 'gap' ? 'gap' : st === 'carried' ? 'carried' : ''}`}>
      <h3>{it.title}</h3>
      {st !== 'gap' && (
        <div className="tags">
          <span className={st}>{STATUS_LABEL[st]}</span>
          {tags.map((t, i) => <span key={i}>{t}</span>)}
        </div>
      )}
      {it.body && <p>{it.body}</p>}
      {it.insight && <p><span className="lab">行銷洞察：</span>{it.insight}</p>}
      {it.apply && <p><span className="lab">創意應用：</span>{it.apply}</p>}
      {it.heat && <p className="heat">熱度依據：{it.heat}</p>}
      {!!it.sources?.length && (
        <p className="src">原始報導：{it.sources.map((s, i) => (
          isUrl(s.u)
            ? <a key={i} href={s.u!} target="_blank" rel="noreferrer">{s.t} ↗</a>
            : <span key={i}>{s.t}</span>
        ))}</p>
      )}
    </article>
  );
}

export default async function Trends({ searchParams }: { searchParams: { day?: string } }) {
  const db = adminDb();
  const [{ data: days }, today] = await Promise.all([
    db.from('ec_daily_trends').select('day').order('day', { ascending: false }).limit(60),
    todayTaipei(),
  ]);
  const list = (days || []).map((r) => r.day as string);
  const day = searchParams.day && list.includes(searchParams.day) ? searchParams.day : list[0];
  const { data: row } = day ? await db.from('ec_daily_trends').select('*').eq('day', day).maybeSingle() : { data: null };
  const r = row?.data as TrendReport | undefined;

  return (
    <main className="page trend-doc">
      <div className="top">
        <span className="tab">Daily Marketing Trend Radar</span>
        <span className="meta">每日行銷趨勢雷達｜每天早上自動更新</span>
      </div>

      {!list.length ? (
        <p className="msg">還沒有存過任何一天的報告。排程會在明天早上 8 點第一次寫入。</p>
      ) : (
        <>
          <div className="days">
            {list.map((d) => {
              const { md, wd } = dayLabel(d);
              return (
                <a key={d} href={`/trends?day=${d}`} aria-current={d === day}>
                  {md}<small>週{wd}{d === today ? '・今天' : ''}</small>
                </a>
              );
            })}
          </div>

          {r && (
            <>
              <div className="hero">
                <div>
                  <h1>{r.headline}</h1>
                  {r.lede && <p className="lede">{r.lede}</p>}
                </div>
                {!!r.kpis?.length && (
                  <div className="figs">
                    {r.kpis.map((k, i) => (
                      <div className="fig1" key={i}><b>{k.v}</b><span>{k.l}</span></div>
                    ))}
                  </div>
                )}
              </div>

              <nav className="scroll" aria-label="章節">
                {CATEGORIES.map((c) => <a key={c.n} href={`#c${c.n}`}>{c.n} {c.icon} {c.title}</a>)}
                <a href="#status">監測完成度</a>
                {!!r.watch?.length && <a href="#watch">明日觀察</a>}
              </nav>

              {CATEGORIES.map((cat) => {
                const c = r.categories.find((x) => x.n === cat.n);
                return (
                  <section id={`c${cat.n}`} className="cat" key={cat.n}>
                    <header>
                      <div className="n">{cat.n}</div>
                      <h2>{cat.icon} {cat.title}</h2>
                      <p>{c?.summary || cat.scope}</p>
                    </header>
                    <div className="items">
                      {c && c.items.length ? c.items.map((it, i) => <Item it={it} key={i} />) : (
                        <Item it={{ title: '本次未取得符合條件的新增情報。', status: 'gap' }} />
                      )}
                    </div>
                  </section>
                );
              })}

              <section id="status" className="cat">
                <header>
                  <div className="n">✓</div>
                  <h2>今日監測完成度</h2>
                  <p>{r.status_note || ''}</p>
                </header>
                <div className="scroll">
                  <table className="stack">
                    <thead><tr><th>監測項目</th><th>結果</th><th>說明</th></tr></thead>
                    <tbody>
                      {r.status.map((s, i) => (
                        <tr key={i}>
                          <td data-l="監測項目">{s.item}</td>
                          <td data-l="結果" className={s.result}>{RESULT_LABEL[s.result]}</td>
                          <td data-l="說明">{s.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {!!r.watch?.length && (
                <section id="watch" className="cat">
                  <header><div className="n">→</div><h2>明日觀察</h2><p>下一期優先追蹤</p></header>
                  <ul className="watch">{r.watch.map((w, i) => <li key={i}>{w}</li>)}</ul>
                </section>
              )}
            </>
          )}

          <footer>「已查證」代表來源連結有效且日期符合當日範圍；「沿用」代表取自前一日報告、當天未重新查證；找不到可核實資料的類別會如實標示，不以舊聞補數。</footer>
        </>
      )}
    </main>
  );
}
