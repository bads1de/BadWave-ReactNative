import React, { createContext, memo, useContext, useEffect } from "react";
import { ViewStyle } from "react-native";
import Animated, {
  SharedValue,
  cancelAnimation,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { ANIMATION_DURATION } from "@/constants";
import { useThemeStore } from "@/hooks/stores/useThemeStore";

const SKELETON_MIN_OPACITY = 0.35;
const SKELETON_MAX_OPACITY = 0.7;

const SkeletonShimmerContext = createContext<SharedValue<number> | null>(null);

function useShimmerAnimation(): SharedValue<number> {
  const shimmer = useSharedValue(SKELETON_MIN_OPACITY);

  useEffect(() => {
    shimmer.set(
      withRepeat(
        withTiming(SKELETON_MAX_OPACITY, {
          duration: ANIMATION_DURATION.skeleton,
          easing: Easing.inOut(Easing.ease),
        }),
        -1,
        true, // reverse: true → 行きと帰りでアニメーション
      ),
    );

    return () => {
      cancelAnimation(shimmer);
    };
  }, [shimmer]);

  return shimmer;
}

export interface SkeletonGroupProps {
  children: React.ReactNode;
}

function SkeletonGroupProvider({ children }: SkeletonGroupProps) {
  const shimmer = useShimmerAnimation();

  return (
    <SkeletonShimmerContext.Provider value={shimmer}>
      {children}
    </SkeletonShimmerContext.Provider>
  );
}

/**
 * 配下の SkeletonBox 群で単一の Reanimated シマーアニメーションを共有するコンテナ。
 * ネストされた場合は親のアニメーションを再利用し、追加アニメーションを起動しない。
 */
export function SkeletonGroup({ children }: SkeletonGroupProps) {
  const parentShimmer = useContext(SkeletonShimmerContext);

  if (parentShimmer) {
    return <>{children}</>;
  }

  return <SkeletonGroupProvider>{children}</SkeletonGroupProvider>;
}

interface SkeletonBoxProps {
  width?: number | `${number}%`;
  height: number;
  borderRadius?: number;
  style?: ViewStyle;
  testID?: string;
}

interface SkeletonBoxViewProps extends SkeletonBoxProps {
  shimmer: SharedValue<number>;
}

function SkeletonBoxView({
  width = "100%",
  height,
  borderRadius = 8,
  style,
  testID,
  shimmer,
}: SkeletonBoxViewProps) {
  const colors = useThemeStore((state) => state.colors);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: shimmer.value,
  }));

  return (
    <Animated.View
      testID={testID ?? "skeleton-box"}
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.card,
        },
        animatedStyle,
        style,
      ]}
    />
  );
}

function StandaloneSkeletonBox(props: SkeletonBoxProps) {
  const shimmer = useShimmerAnimation();
  return <SkeletonBoxView {...props} shimmer={shimmer} />;
}

/**
 * シマーアニメーション付きスケルトンプレースホルダー
 * SkeletonGroup 配下では親の単一シマーアニメーションを共有し、
 * 単体利用時は独自のアニメーションと cancelAnimation クリーンアップでフォールバックする
 */
function SkeletonBox(props: SkeletonBoxProps) {
  const sharedShimmer = useContext(SkeletonShimmerContext);

  if (sharedShimmer) {
    return <SkeletonBoxView {...props} shimmer={sharedShimmer} />;
  }

  return <StandaloneSkeletonBox {...props} />;
}

export default memo(SkeletonBox);
