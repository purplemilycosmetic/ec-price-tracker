// 每日行銷趨勢雷達：七大類別的每日情報，存成 JSON 留存歷史可回顧
export const CATEGORIES = [
  { n: '1', icon: '🔥', title: '熱門影音', scope: 'YouTube 一般影片及 Shorts、TikTok、Instagram Reels、Facebook 影片' },
  { n: '2', icon: '💬', title: '全民熱門話題', scope: '政治、社會、生活、娛樂、運動、科技、迷因、流行語' },
  { n: '3', icon: '⭐', title: '網紅與藝人動態', scope: '高人氣及新興創作者、藝人、KOL、話題人物' },
  { n: '4', icon: '💡', title: '品牌創意行銷', scope: '所有消費品產業的廣告、聯名、活動、社群創意' },
  { n: '5', icon: '🛍️', title: '消費品產業動態', scope: '食品、飲料、美妝、髮品、服飾、精品、3C、家居等' },
  { n: '6', icon: '🌏', title: '消費與流行文化', scope: '消費行為、生活風格、審美變化、新興文化' },
  { n: '7', icon: '🤖', title: '數位行銷與 AI', scope: '平台功能、行銷工具、廣告技術、AI 創意應用' },
] as const;
export type CategoryN = (typeof CATEGORIES)[number]['n'];

export type ItemStatus = 'verified' | 'carried' | 'gap';
export type TrendSource = { t: string; u?: string | null };
export type TrendItem = {
  title: string;
  status?: ItemStatus; // verified=已查證(今天新查證) carried=沿用(前一天未重新查證) gap=未取得(說明留白原因)
  region?: string | null;
  date?: string | null;
  tags?: string[];
  body?: string | null; // 內容
  insight?: string | null; // 行銷洞察
  apply?: string | null; // 創意應用
  heat?: string | null; // 熱度／重要性依據
  sources?: TrendSource[];
};
export type TrendCategory = { n: CategoryN | string; title: string; summary?: string | null; items: TrendItem[] };
export type StatusResult = 'ok' | 'partial' | 'no';
export type StatusRow = { item: string; result: StatusResult; note?: string | null };
export type Kpi = { v: string; l: string };
export type TrendReport = {
  headline: string;
  lede?: string | null;
  kpis?: Kpi[];
  categories: TrendCategory[];
  status: StatusRow[];
  status_note?: string | null;
  watch?: string[]; // 明日觀察重點
};

export const STATUS_LABEL: Record<ItemStatus, string> = { verified: '已查證', carried: '沿用', gap: '未取得' };
export const RESULT_LABEL: Record<StatusResult, string> = { ok: '已取得', partial: '部分取得', no: '未完成' };
