// 每日行銷趨勢雷達：七大類別的每日情報，存成 JSON 留存歷史可回顧
export const CATEGORIES = [
  { key: 'video', icon: '🔥', name: '熱門影音', scope: 'YouTube 一般影片及 Shorts、TikTok、Instagram Reels、Facebook 影片' },
  { key: 'topics', icon: '💬', name: '全民熱門話題', scope: '政治、社會、生活、娛樂、運動、科技、迷因、流行語' },
  { key: 'creators', icon: '⭐', name: '網紅與藝人動態', scope: '高人氣及新興創作者、藝人、KOL、話題人物' },
  { key: 'brand', icon: '💡', name: '品牌創意行銷', scope: '所有消費品產業的廣告、聯名、活動、社群創意' },
  { key: 'industry', icon: '🛍️', name: '消費品產業動態', scope: '食品、飲料、美妝、髮品、服飾、精品、3C、家居等' },
  { key: 'culture', icon: '🌏', name: '消費與流行文化', scope: '消費行為、生活風格、審美變化、新興文化' },
  { key: 'digital', icon: '🤖', name: '數位行銷與 AI', scope: '平台功能、行銷工具、廣告技術、AI 創意應用' },
] as const;
export type CategoryKey = (typeof CATEGORIES)[number]['key'];

export type TrendItem = {
  title: string;
  region?: string | null;
  date?: string | null;
  content?: string | null;
  heat_basis?: string | null; // 熱度／重要性依據
  insight?: string | null; // 行銷洞察
  creative?: string | null; // 創意應用（可借鏡的做法）
  source_url?: string | null;
  source_title?: string | null;
};
export type TrendCategory = { key: CategoryKey | string; items: TrendItem[]; note?: string | null };
export type CompletionRow = { item: string; result: string };
export type TrendReport = {
  title?: string | null; // 例如「補發」「正常」註記
  categories: TrendCategory[];
  completion?: CompletionRow[]; // 監測完成度
  closing_note?: string | null; // 當日的誠實度/缺漏說明
  generated_at?: string | null;
};

export const completionTone = (r: string) => (/已取得|完成/.test(r) ? 'good' : /部分/.test(r) ? 'mid' : /未完成|未取得/.test(r) ? 'bad' : 'mid');
