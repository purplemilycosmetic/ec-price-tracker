import { adminDb, todayTaipei } from '@/lib/db';
import { CATEGORIES, completionTone, type TrendReport } from '@/lib/trends';

export const dynamic = 'force-dynamic';

const md = (d: string) => d.slice(5).replace('-', '/');

export default async function Trends({ searchParams }: { searchParams: { day?: string } }) {
  const db = adminDb();
  const [{ data: days }, today] = await Promise.all([
    db.from('ec_daily_trends').select('day').order('day', { ascending: false }).limit(60),
    todayTaipei(),
  ]);
  const list = (days || []).map((r) => r.day as string);
  const day = searchParams.day && list.includes(searchParams.day) ? searchParams.day : list[0];
  const { data: row } = day ? await db.from('ec_daily_trends').select('*').eq('day', day).maybeSingle() : { data: null };
  const report = row?.data as TrendReport | undefined;

  return (
    <main className="page">
      <section className="search-head">
        <h1 className="display">每日行銷趨勢雷達</h1>
        <p className="lede">
          每天台灣時間早上 8 點自動搜尋整理：熱門影音、全民話題、網紅藝人、品牌創意行銷、消費品產業、消費文化、數位行銷與 AI 七大類別，
          台灣優先、全球其次，只收最近 24～48 小時發布或正在升溫的內容，附原始連結與可查證的熱度依據。
        </p>
        {!list.length && <p className="empty">還沒有存過任何一天的報告。排程會在明天早上 8 點第一次寫入。</p>}
      </section>

      {list.length > 0 && (
        <nav className="seg" style={{ flexWrap: 'wrap' }}>
          {list.map((d) => (
            <a key={d} className={d === day ? 'on' : ''} href={`/trends?day=${d}`}>{md(d)}{d === today && '（今天）'}</a>
          ))}
        </nav>
      )}

      {report && (
        <>
          <section className="block" id="completion">
            <div className="block-head">
              <h2>{day && md(day)} 監測完成度{report.title ? `・${report.title}` : ''}</h2>
            </div>
            {report.completion && report.completion.length > 0 && (
              <div className="table-wrap"><table className="grid-table hist-table">
                <thead><tr><th>監測項目</th><th>結果</th></tr></thead>
                <tbody>
                  {report.completion.map((c, i) => (
                    <tr key={i} className="row-static">
                      <th scope="row">{c.item}</th>
                      <td data-label="結果"><span className={`lv lv-${completionTone(c.result)}`}>{c.result}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
            {report.closing_note && <p className="warn" style={{ marginTop: 10, whiteSpace: 'pre-wrap' }}>{report.closing_note}</p>}
          </section>

          {CATEGORIES.map((cat) => {
            const c = report.categories.find((x) => x.key === cat.key);
            return (
              <section className="block" key={cat.key} id={cat.key}>
                <div className="block-head">
                  <h2>{cat.icon} {cat.name}</h2>
                  <p>{cat.scope}</p>
                </div>
                {!c || !c.items.length ? (
                  <p className="none">{c?.note || '本次搜尋未取得符合條件的新增情報。'}</p>
                ) : (
                  <div className="trend-cards">
                    {c.items.map((it, i) => (
                      <article className="trend-card" key={i}>
                        <h3>{it.title}</h3>
                        <p className="trend-meta">
                          {[it.region, it.date].filter(Boolean).join('｜')}
                        </p>
                        {it.content && <p className="trend-body">{it.content}</p>}
                        {it.heat_basis && <p className="trend-row"><b>熱度依據：</b>{it.heat_basis}</p>}
                        {it.insight && <p className="trend-row trend-insight"><b>行銷洞察：</b>{it.insight}</p>}
                        {it.creative && <p className="trend-row"><b>創意應用：</b>{it.creative}</p>}
                        {it.source_url && (
                          <a className="trend-src" href={it.source_url} target="_blank" rel="noreferrer">{it.source_title || '原始報導'} →</a>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
