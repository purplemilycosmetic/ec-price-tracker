import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/db';
import type { TrendReport } from '@/lib/trends';

export const dynamic = 'force-dynamic';

const authed = (req: NextRequest, key?: string) => {
  const auth = req.headers.get('authorization');
  return (process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`) || (process.env.ADMIN_KEY && key === process.env.ADMIN_KEY);
};

// 列出已存的日期，或取某一天的報告：/api/trends?day=2026-12-02
export async function GET(req: NextRequest) {
  const day = req.nextUrl.searchParams.get('day');
  const db = adminDb();
  if (day) {
    const { data } = await db.from('ec_daily_trends').select('*').eq('day', day).maybeSingle();
    return NextResponse.json({ day, report: data?.data ?? null });
  }
  const { data } = await db.from('ec_daily_trends').select('day').order('day', { ascending: false }).limit(90);
  return NextResponse.json({ days: (data || []).map((r) => r.day) });
}

// 每日排程寫入當天的行銷趨勢雷達報告（day: YYYY-MM-DD, report: TrendReport）
export async function POST(req: NextRequest) {
  const b = await req.json();
  if (!authed(req, b.key)) return NextResponse.json({ error: '管理密碼錯誤' }, { status: 401 });
  const day = String(b.day || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NextResponse.json({ error: 'day 格式需為 YYYY-MM-DD' }, { status: 400 });
  const report = b.report as TrendReport;
  if (!report || !Array.isArray(report.categories)) return NextResponse.json({ error: '缺少 report.categories' }, { status: 400 });
  const db = adminDb();
  const { error } = await db.from('ec_daily_trends').upsert({ day, data: report, updated_at: new Date().toISOString() }, { onConflict: 'day' });
  if (error) return NextResponse.json({ error: String(error.message).slice(0, 300) }, { status: 500 });
  return NextResponse.json({ ok: true, day });
}
