import { NextRequest, NextResponse } from 'next/server';
import { lookup, googleTrends, splitKeywords } from '@/lib/market';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// 市場熱度查詢：/api/market?q=理膚寶水 B5（多個關鍵字用逗號分隔，最多 3 個）
export async function GET(req: NextRequest) {
  const kws = splitKeywords(req.nextUrl.searchParams.get('q') || '');
  if (!kws.length) return NextResponse.json({ error: '請提供 q' }, { status: 400 });
  const save = req.nextUrl.searchParams.get('save') !== '0';
  const [reports, trends] = await Promise.all([
    Promise.all(kws.map((k) => lookup(k, save))),
    googleTrends(kws),
  ]);
  return NextResponse.json({ keywords: kws, reports, trends });
}
