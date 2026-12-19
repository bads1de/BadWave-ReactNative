import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Header from "@/components/common/Header";

jest.mock("@/hooks/stores/useHeaderStore", () => ({
  useHeaderStore: jest.fn(),
}));

jest.mock("@/hooks/stores/useAuthStore", () => ({
  useAuthStore: jest.fn(),
}));

jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/hooks/data/useUser", () => ({
  useUser: jest.fn(),
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: "Ionicons",
}));

jest.mock("expo-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    Image: (props: any) =>
      React.createElement(View, { testID: "expo-image", ...props }),
  };
});

// モックの定義
const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

const { useHeaderStore } = require("@/hooks/stores/useHeaderStore");
const { useAuthStore } = require("@/hooks/stores/useAuthStore");
const { useAuth } = require("@/providers/AuthProvider");
const { useUser } = require("@/hooks/data/useUser");

describe("Header", () => {
  let setShowAuthModal: jest.Mock;

  beforeEach(() => {
    setShowAuthModal = jest.fn();
    // Zustandのセレクタパターンに対応するためのモック実装
    useHeaderStore.mockImplementation((selector: any) =>
      selector({ showHeader: true }),
    );
    useAuthStore.mockImplementation((selector: any) =>
      selector({ setShowAuthModal }),
    );

    useAuth.mockReturnValue({ session: null });
    useUser.mockReturnValue({ data: null });
    // モックのリセット
    mockPush.mockClear();
    setShowAuthModal.mockClear();
  });

  const renderHeader = () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <Header />
      </QueryClientProvider>,
    );
  };

  it("renders without crashing", () => {
    const { UNSAFE_root } = renderHeader();
    expect(UNSAFE_root).toBeTruthy();
  });

  it("navigates to /account when user icon is pressed (logged in)", () => {
    // ログイン状態にする
    useAuth.mockReturnValue({ session: { user: { id: "test-user" } } });
    useUser.mockReturnValue({
      data: { avatar_url: "https://example.com/avatar.png" },
    });

    const { getByTestId } = renderHeader();
    const userButton = getByTestId("user-icon-button");

    fireEvent.press(userButton);

    expect(mockPush).toHaveBeenCalledWith("/account");
  });

  it("opens auth modal when login button is pressed (logged out)", () => {
    // 未ログイン状態（デフォルト）
    const { getByText } = renderHeader();
    const loginButton = getByText("LOG_IN");

    fireEvent.press(loginButton);

    expect(setShowAuthModal).toHaveBeenCalledWith(true);
  });

  it("ログイン時のアバター expo-image に cachePolicy='memory-disk' と recyclingKey を設定する", () => {
    useAuth.mockReturnValue({ session: { user: { id: "test-user" } } });
    useUser.mockReturnValue({
      data: {
        id: "test-user",
        avatar_url: "https://example.com/avatar.png",
      },
    });

    const { getAllByTestId } = renderHeader();
    const images = getAllByTestId("expo-image");
    const avatarImage = images[images.length - 1];

    expect(avatarImage.props.source).toEqual({
      uri: "https://example.com/avatar.png",
    });
    expect(avatarImage.props.cachePolicy).toBe("memory-disk");
    expect(avatarImage.props.recyclingKey).toBe(
      "https://example.com/avatar.png",
    );
  });

  it("avatar_url 未取得時も session.user.id をフォールバック recyclingKey として設定する", () => {
    useAuth.mockReturnValue({ session: { user: { id: "session-user-9" } } });
    useUser.mockReturnValue({ data: null });

    const { getAllByTestId } = renderHeader();
    const images = getAllByTestId("expo-image");
    const avatarImage = images[images.length - 1];

    expect(avatarImage.props.cachePolicy).toBe("memory-disk");
    expect(avatarImage.props.recyclingKey).toBe("session-user-9");
  });
});
