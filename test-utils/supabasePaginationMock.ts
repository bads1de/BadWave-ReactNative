/**
 * PostgREST の `.order().order().range()` チェーンを模したページ取得モック。
 * range(from, to) は配列を実際にスライスして返すため、fetchAllRows の複数ページ取得を検証できる。
 */
export function createPaginatedResult<T>(
  data: T[] | null,
  error: { message: string } | null = null,
) {
  const range = jest.fn(async (from: number, to: number) => {
    if (data === null) {
      return { data: null, error };
    }
    return {
      data: data.slice(from, to + 1),
      error: null,
    };
  });

  const builder: {
    order: jest.Mock;
    range: jest.Mock;
  } = {
    order: jest.fn(() => builder),
    range,
  };

  return builder;
}
