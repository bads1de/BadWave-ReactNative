import { useQuery } from "@tanstack/react-query";
import { CACHED_QUERIES } from "@/constants";
import { getUser } from "@/actions/user/getUser";
import { useAuth } from "@/providers/AuthProvider";

/**
 * ユーザー情報を取得するためのカスタムフック
 * @returns {UseQueryResult<User | null, Error>} ユーザー情報のクエリ結果
 */
export const useUser = () => {
  const { session } = useAuth();
  const userId = session?.user?.id;

  return useQuery({
    queryKey: [CACHED_QUERIES.user, userId],
    queryFn: () => getUser(userId),
    enabled: !!userId,
  });
};

export default useUser;
