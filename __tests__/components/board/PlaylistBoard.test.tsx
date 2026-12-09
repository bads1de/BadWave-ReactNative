import React from "react";
import { render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PlaylistBoard from "@/components/board/PlaylistBoard";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return Reanimated;
});
jest.mock("expo-image", () => ({ Image: "Image" }));
jest.mock("expo-router", () => ({
  useRouter: jest.fn(() => ({ push: jest.fn() })),
}));
jest.mock("@/components/item/PlaylistItem", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/Loading", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/Error", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/hooks/data/useGetPublicPlaylists", () => ({
  useGetPublicPlaylists: jest.fn(() => ({
    data: [],
    isLoading: false,
    error: null,
  })),
}));
jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector: (state: any) => unknown) =>
    selector({
      colors: { card: "#222", glow: "#333", primary: "#000" },
    }),
  ),
}));

const { useGetPublicPlaylists } = require("@/hooks/data/useGetPublicPlaylists");

describe("PlaylistBoard", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<PlaylistBoard />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("プレイリストデータがある場合、Image に recyclingKey={String(playlist.id)} が渡されること", () => {
    useGetPublicPlaylists.mockReturnValue({
      data: [
        {
          id: "pl-1",
          user_id: "u1",
          title: "Chill Mix",
          image_path: "https://example.com/pl1.jpg",
          user_name: "DJ Test",
          is_public: true,
          created_at: "2024-01-01",
        },
      ],
      isLoading: false,
      error: null,
    });

    const { UNSAFE_getByType } = render(<PlaylistBoard />, { wrapper });
    const image = UNSAFE_getByType("Image" as any);
    expect(image.props.recyclingKey).toBe("pl-1");
  });
});
