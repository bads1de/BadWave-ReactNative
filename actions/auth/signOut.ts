import { supabase } from "@/lib/supabase";
import { clearUserLocalData } from "@/actions/auth/clearUserLocalData";

/**
 * サインアウトする
 *
 * @throws {Error} Supabase の認証エラー
 */
export const signOut = async (): Promise<void> => {
  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }

  try {
    await clearUserLocalData();
  } catch (cleanupError) {
    console.warn("Failed to clear local user data on sign out:", cleanupError);
  }
};

export default signOut;