const MS_PER_DAY = 24 * 60 * 60 * 1000;

function subtractDays(date: Date, days: number): Date {
  return new Date(date.getTime() - days * MS_PER_DAY);
}

/**
 * date-fns の subMonths と同じ月末丸め仕様（例: 3/31 → 2/28 or 2/29）で月を減算する
 */
function subtractMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const originalDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() - months);
  const lastDayOfTargetMonth = new Date(
    result.getFullYear(),
    result.getMonth() + 1,
    0,
  ).getDate();
  result.setDate(Math.min(originalDay, lastDayOfTargetMonth));
  return result;
}

/**
 * トレンド期間に基づいて日付フィルターを返す共通ヘルパー
 *
 * useSyncTrendSongs と useGetTrendSongs で重複していた
 * switch (period) ロジックを共通化。
 *
 * @param period - 期間 ("all" | "month" | "week" | "day")
 * @param baseDate - 基準日時（省略時は現在時刻）
 * @returns ISO日付文字列、または "all" の場合は null
 */
export function getTrendDateFilter(
  period: "all" | "month" | "week" | "day",
  baseDate: Date = new Date(),
): string | null {
  switch (period) {
    case "month":
      return subtractMonths(baseDate, 1).toISOString();
    case "week":
      return subtractDays(baseDate, 7).toISOString();
    case "day":
      return subtractDays(baseDate, 1).toISOString();
    default:
      return null;
  }
}
