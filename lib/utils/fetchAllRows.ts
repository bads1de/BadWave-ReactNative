import { runQuery } from "@/lib/utils/supabaseQuery";
import type { QueryPurpose } from "@/lib/utils/retry";

export const SUPABASE_PAGE_SIZE = 1000;
export const MAX_SUPABASE_PAGES = 10000;

interface SupabasePageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface FetchAllRowsOptions {
  pageSize?: number;
  purpose?: QueryPurpose;
  signal?: AbortSignal;
}

/** 同期処理の中断を検出し、旧ユーザー/旧クエリによる DB 更新を防ぐ */
export function throwIfSyncAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) {
    return;
  }
  const error = new Error("Sync aborted");
  error.name = "AbortError";
  throw error;
}

/**
 * Supabase/PostgREST の max-rows 制限を避けて全件をページ取得する。
 * 各ページのクエリはコールバック内で生成し、リトライ時にビルダーを再利用しない。
 * ページサイズより少ない応答が返るサーバー設定 (max-rows < pageSize) にも備え、
 * 空応答が返るまで取得済み件数だけ offset を進める。
 */
export async function fetchAllRows<T>(
  createPageQuery: (
    from: number,
    to: number,
  ) => PromiseLike<SupabasePageResult<T>>,
  options: FetchAllRowsOptions = {},
): Promise<T[]> {
  const pageSize = options.pageSize ?? SUPABASE_PAGE_SIZE;
  const purpose = options.purpose ?? "read";
  const signal = options.signal;

  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new RangeError(`pageSize must be a positive integer, got ${pageSize}`);
  }

  const rows: T[] = [];
  let from = 0;

  for (let pageCount = 0; pageCount < MAX_SUPABASE_PAGES; pageCount++) {
    throwIfSyncAborted(signal);
    const pageFrom = from;
    const pageTo = from + pageSize - 1;
    const page = await runQuery(
      () => createPageQuery(pageFrom, pageTo),
      { purpose },
    );
    throwIfSyncAborted(signal);

    if (page === null) {
      throw new Error("Supabase returned null data; aborting sync to prevent data loss.");
    }
    if (page.length === 0) {
      return rows;
    }

    rows.push(...page);
    from += page.length;
  }

  throw new Error(
    `Pagination exceeded ${MAX_SUPABASE_PAGES} pages; aborting to prevent incomplete sync.`,
  );
}
