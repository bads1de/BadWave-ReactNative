import React from "react";
import { render } from "@testing-library/react-native";
import HeroBoard from "@/components/board/HeroBoard";

jest.mock("expo-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    ImageBackground: ({ children, ...props }: any) =>
      React.createElement(
        View,
        { testID: "hero-image-background", ...props },
        children,
      ),
  };
});
jest.mock("expo-linear-gradient", () => ({ LinearGradient: "LinearGradient" }));
jest.mock("expo-router", () => ({ useRouter: jest.fn() }));
jest.mock("expo-haptics", () => ({
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  impactAsync: jest.fn(),
  NotificationFeedbackType: {
    Success: "success",
    Warning: "warning",
    Error: "error",
  },
  ImpactFeedbackStyle: {
    Light: "light",
    Medium: "medium",
    Heavy: "heavy",
  },
}));

// Mock for react-native-reanimated with callback support
jest.mock("react-native-reanimated", () => {
  const React = require("react");
  const { View, Text, ScrollView } = require("react-native");

  return {
    __esModule: true,
    default: {
      View: View,
      Text: Text,
      ScrollView: ScrollView,
      createAnimatedComponent: jest.fn((component) => component),
    },
    createAnimatedComponent: jest.fn((component) => component),
    useSharedValue: jest.fn((initialValue) => {
      const ref = { value: initialValue };
      return ref;
    }),
    useAnimatedScrollHandler: jest.fn(() => ({})),
    useAnimatedStyle: jest.fn((callback) => {
      // Execute the callback to get styles
      try {
        return callback() || {};
      } catch {
        return {};
      }
    }),
    withTiming: jest.fn((value, config, callback) => {
      // Execute callback synchronously so test passes
      if (callback) {
        callback(true);
      }
      return value;
    }),
    withSpring: jest.fn((value) => value),
    runOnJS: jest.fn((fn) => {
      return () => fn();
    }),
    Easing: {
      ease: jest.fn(),
      bezier: jest.fn(),
      inOut: jest.fn(),
      out: jest.fn(),
      in: jest.fn(),
    },
  };
});

jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("@/constants", () => ({
  genreCards: [
    { id: 1, name: "Retro Wave", emoji: "🌆" },
    { id: 2, name: "Electro House", emoji: "⚡" },
    { id: 3, name: "Nu Disco", emoji: "💿" },
  ],
}));

const { useRouter } = require("expo-router");

describe("HeroBoard", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useRouter.mockReturnValue({ push: jest.fn() });
  });

  it("renders without crashing", () => {
    const { getByText, getAllByText } = render(<HeroBoard />);
    expect(getByText("Electro House")).toBeTruthy();
    expect(getAllByText("DISCOVER").length).toBeGreaterThan(0);
  });

  it("各ジャンルカードの expo-image に recyclingKey・cachePolicy='memory-disk'、先頭カードに priority='high' を設定する", () => {
    const { getAllByTestId } = render(<HeroBoard />);
    const images = getAllByTestId("hero-image-background");

    expect(images).toHaveLength(3);
    expect(images[0].props.recyclingKey).toBe("Retro Wave");
    expect(images[0].props.cachePolicy).toBe("memory-disk");
    expect(images[0].props.priority).toBe("high");

    expect(images[1].props.recyclingKey).toBe("Electro House");
    expect(images[1].props.cachePolicy).toBe("memory-disk");
    expect(images[1].props.priority).toBe("normal");

    expect(images[2].props.recyclingKey).toBe("Nu Disco");
    expect(images[2].props.cachePolicy).toBe("memory-disk");
    expect(images[2].props.priority).toBe("normal");
  });
});
