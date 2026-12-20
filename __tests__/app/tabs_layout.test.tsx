import React from "react";
import { render } from "@testing-library/react-native";
import TabLayout from "@/app/(tabs)/_layout";

let capturedTabsProps: any = null;

jest.mock("expo-router", () => {
  const TabsMock: any = (props: any) => {
    capturedTabsProps = props;
    return null;
  };
  TabsMock.Screen = () => null;
  return {
    Tabs: TabsMock,
  };
});

jest.mock("@/components/common/Header", () => () => null);
jest.mock("@/components/player/PlayerContainer", () => () => null);

jest.mock("@/hooks/stores/usePlayerStore", () => ({
  usePlayerStore: jest.fn((selector: any) => selector({ showPlayer: false })),
}));
jest.mock("@/hooks/stores/useHeaderStore", () => ({
  useHeaderStore: jest.fn((selector: any) => selector({ showHeader: true })),
}));
jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector: any) =>
    selector({
      colors: {
        background: "#000",
        text: "#fff",
        border: "#222",
        primary: "#D4AF37",
        subText: "#999",
      },
    }),
  ),
}));

describe("TabLayout", () => {
  beforeEach(() => {
    capturedTabsProps = null;
  });

  it("Tabs の screenOptions に freezeOnBlur: true が設定されている", () => {
    render(<TabLayout />);

    expect(capturedTabsProps).toBeTruthy();
    expect(capturedTabsProps.screenOptions).toEqual(
      expect.objectContaining({
        freezeOnBlur: true,
      }),
    );
  });
});
