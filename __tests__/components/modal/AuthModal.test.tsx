import React from "react";
import { Alert } from "react-native";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import AuthModal from "@/components/modal/AuthModal";
import signInWithEmailAction from "@/actions/auth/signInWithEmail";
import signUpWithEmailAction from "@/actions/auth/signUpWithEmail";
import signInWithGoogleIdToken from "@/actions/auth/signInWithGoogleIdToken";
import { GoogleSignin, statusCodes } from "@react-native-google-signin/google-signin";

const mockSetShowAuthModal = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockResetQueries = jest.fn();

jest.mock("@/actions/auth/signInWithEmail", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("@/actions/auth/signUpWithEmail", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("@/actions/auth/signInWithGoogleIdToken", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("@/actions/auth/signOut", () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock("@react-native-google-signin/google-signin", () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(),
    signIn: jest.fn(),
  },
  statusCodes: {
    SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED",
    IN_PROGRESS: "IN_PROGRESS",
    PLAY_SERVICES_NOT_AVAILABLE: "PLAY_SERVICES_NOT_AVAILABLE",
  },
}));

jest.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signInWithPassword: jest.fn(),
      signUp: jest.fn(),
      signInWithIdToken: jest.fn(),
      signOut: jest.fn(),
    },
  },
}));

jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(() => ({
    session: null,
  })),
}));

jest.mock("@/hooks/stores/useAuthStore", () => ({
  useAuthStore: jest.fn((selector) =>
    selector({
      showAuthModal: true,
      setShowAuthModal: mockSetShowAuthModal,
    }),
  ),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: jest.fn(() => ({
    invalidateQueries: mockInvalidateQueries,
    resetQueries: mockResetQueries,
  })),
}));

jest.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: any) => children,
}));

jest.mock("lucide-react-native", () => ({
  Chrome: () => null,
  Mail: () => null,
  Lock: () => null,
  LogOut: () => null,
  X: () => null,
}));

jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector) =>
    selector({
      colors: {
        primary: "#FF0000",
        primaryDark: "#FFFFFF",
        text: "#FFFFFF",
        subText: "#888888",
        background: "#000000",
        card: "#111111",
        border: "#333333",
      },
    }),
  ),
}));

jest.mock("@/constants/theme", () => ({
  FONTS: {
    title: "System",
    body: "System",
    bold: "System",
    semibold: "System",
  },
}));

describe("AuthModal", () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(jest.fn());
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it("should render login form when no session", () => {
    const { getByText } = render(<AuthModal />);

    expect(getByText("BadWave")).toBeTruthy();
    expect(getByText("ログイン")).toBeTruthy();
  });

  it("should render sign up form when toggled", () => {
    const { getByText } = render(<AuthModal />);

    fireEvent.press(getByText("アカウントをお持ちでない方はこちら"));

    expect(getByText("アカウントを作成")).toBeTruthy();
  });

  it("should toggle between login and sign up", () => {
    const { getByText } = render(<AuthModal />);

    fireEvent.press(getByText("アカウントをお持ちでない方はこちら"));
    expect(getByText("アカウントを作成")).toBeTruthy();

    fireEvent.press(getByText("すでにアカウントをお持ちの方はこちら"));
    expect(getByText("ログイン")).toBeTruthy();
  });

  it("should render Google login button", () => {
    const { getByText } = render(<AuthModal />);
    expect(getByText("Googleでログイン")).toBeTruthy();
  });

  it("メールログイン成功時にモーダルを閉じ、loading を解除する", async () => {
    (signInWithEmailAction as jest.Mock).mockResolvedValueOnce(undefined);
    const { getByPlaceholderText, getByText } = render(<AuthModal />);

    fireEvent.changeText(
      getByPlaceholderText("メールアドレス"),
      "user@example.com",
    );
    fireEvent.changeText(getByPlaceholderText("パスワード"), "secret123");
    fireEvent.press(getByText("ログイン"));

    await waitFor(() => {
      expect(signInWithEmailAction).toHaveBeenCalledWith(
        "user@example.com",
        "secret123",
      );
      expect(mockInvalidateQueries).toHaveBeenCalled();
      expect(mockSetShowAuthModal).toHaveBeenCalledWith(false);
    });
    expect(getByText("ログイン")).toBeTruthy();
  });

  it("メールログイン失敗時にアラートを表示し、loading を解除する", async () => {
    (signInWithEmailAction as jest.Mock).mockRejectedValueOnce(
      new Error("Invalid credentials"),
    );
    const { getByPlaceholderText, getByText } = render(<AuthModal />);

    fireEvent.changeText(
      getByPlaceholderText("メールアドレス"),
      "user@example.com",
    );
    fireEvent.changeText(getByPlaceholderText("パスワード"), "wrong");
    fireEvent.press(getByText("ログイン"));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith("エラー", "Invalid credentials");
    });
    expect(getByText("ログイン")).toBeTruthy();
  });

  it("サインアップ成功時にログイン画面へ戻し、loading を解除する", async () => {
    (signUpWithEmailAction as jest.Mock).mockResolvedValueOnce(undefined);
    const { getByPlaceholderText, getByText } = render(<AuthModal />);

    fireEvent.press(getByText("アカウントをお持ちでない方はこちら"));
    fireEvent.changeText(
      getByPlaceholderText("メールアドレス"),
      "new@example.com",
    );
    fireEvent.changeText(getByPlaceholderText("パスワード"), "secret123");
    fireEvent.changeText(
      getByPlaceholderText("パスワード（確認用）"),
      "secret123",
    );
    fireEvent.press(getByText("アカウントを作成"));

    await waitFor(() => {
      expect(signUpWithEmailAction).toHaveBeenCalledWith(
        "new@example.com",
        "secret123",
      );
      expect(getByText("ログイン")).toBeTruthy();
    });
  });

  it("Google ログイン成功時・キャンセル時に loading を解除する", async () => {
    (GoogleSignin.hasPlayServices as jest.Mock).mockResolvedValueOnce(true);
    (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
      type: "success",
      data: { idToken: "id-token-1" },
    });
    (signInWithGoogleIdToken as jest.Mock).mockResolvedValueOnce(undefined);

    const { getByText } = render(<AuthModal />);
    fireEvent.press(getByText("Googleでログイン"));

    await waitFor(() => {
      expect(signInWithGoogleIdToken).toHaveBeenCalledWith("id-token-1");
      expect(mockSetShowAuthModal).toHaveBeenCalledWith(false);
    });

    jest.clearAllMocks();

    // v13 形式のキャンセル（{ type: "cancelled", data: null }）時は Supabase 呼び出し・アラート・クローズを行わない
    (GoogleSignin.hasPlayServices as jest.Mock).mockResolvedValueOnce(true);
    (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
      type: "cancelled",
      data: null,
    });

    fireEvent.press(getByText("Googleでログイン"));

    await waitFor(() => {
      expect(getByText("ログイン")).toBeTruthy();
    });
    expect(signInWithGoogleIdToken).not.toHaveBeenCalled();
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
    expect(mockSetShowAuthModal).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();

    // 例外形式のキャンセル時もアラートを出さずに loading 解除
    const cancelErr = Object.assign(new Error("cancelled"), {
      code: statusCodes.SIGN_IN_CANCELLED,
    });
    (GoogleSignin.hasPlayServices as jest.Mock).mockResolvedValueOnce(true);
    (GoogleSignin.signIn as jest.Mock).mockRejectedValueOnce(cancelErr);

    fireEvent.press(getByText("Googleでログイン"));

    await waitFor(() => {
      expect(getByText("ログイン")).toBeTruthy();
    });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it("サインアウト時は AuthProvider にクリーンアップを一本化し queryClient.resetQueries を呼ばない", async () => {
    const useAuthMock = jest.requireMock("@/providers/AuthProvider")
      .useAuth as jest.Mock;
    const signOutMock = jest.requireMock("@/actions/auth/signOut")
      .default as jest.Mock;
    signOutMock.mockResolvedValueOnce(undefined);
    useAuthMock.mockReturnValueOnce({
      session: { user: { id: "user-1", email: "user@example.com" } },
    });

    const { getByText } = render(<AuthModal />);
    fireEvent.press(getByText("ログアウト"));

    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledTimes(1);
      expect(mockSetShowAuthModal).toHaveBeenCalledWith(false);
    });
    expect(mockResetQueries).not.toHaveBeenCalled();
  });
});
