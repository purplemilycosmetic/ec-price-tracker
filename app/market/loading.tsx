export default function Loading() {
  return (
    <main className="page mk">
      <section className="search-head">
        <h1 className="display">市場熱度</h1>
        <p className="lede">正在查詢 Yahoo購物中心、露天、各通路上架數、Google 新聞與論壇資料，大約需要 10–20 秒…</p>
        <div className="mk-loading" aria-hidden="true"><span /><span /><span /></div>
      </section>
    </main>
  );
}
