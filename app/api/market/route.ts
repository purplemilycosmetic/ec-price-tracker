import { NextRequest, NextResponse } from 'next/server';
import { lookup, googleTrends, splitKeywords } from '@/lib/market';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 市場熱度查詢：/api/market?q=舒益SOS舒緩乾癢噴霧&rel=乾癢 噴霧&must=&exclude=
// 多個關鍵字用逗號分隔（最多 3 個）；rel／must／exclude 只用在單一關鍵字
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const kws = splitKeywords(sp.get('q') || '');
  if (!kws.length) return NextResponse.json({ error: '請提供 q' }, { status: 400 });
  const opt = kws.length === 1 ? { rel: sp.get('rel') || '', must: sp.get('must') || '', exclude: sp.get('exclude') || '' } : {};
  const save = sp.get('save') !== '0';
  const [reports, trends] = await Promise.all([
    Promise.all(kws.map((k) => lookup(k, opt, save))),
    googleTrends(kws),
  ]);
  return NextResponse.json({ keywords: kws, reports, trends });
}
