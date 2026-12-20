import React, { useCallback } from "react";
import { View, StyleSheet, TouchableOpacity, StatusBar } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Toast from "react-native-toast-message";
import Song from "@/types";
import { useOnRepeatStore } from "@/hooks/stores/useOnRepeatStore";
import { usePlayControls } from "@/hooks/audio/useAudioPlayer";
import { useStableCallback } from "@/hooks/common/useStableCallback";
import OnRepeatPlayerList from "@/components/onRepeat/player/OnRepeatPlayerList";

/**
 * OnRepeat Player のメイン画面
 * 全画面モーダルとして表示され、曲のプレビューを提供
 */
export default function OnRepeatPlayer() {
  const isVisible = useOnRepeatStore((state) => state.isVisible);
  const songs = useOnRepeatStore((state) => state.songs);
  const currentIndex = useOnRepeatStore((state) => state.currentIndex);
  const setCurrentIndex = useOnRepeatStore((state) => state.setCurrentIndex);
  const close = useOnRepeatStore((state) => state.close);

  // 各セルで重複生成しないよう、フル再生コントロールは親で 1 回のみ生成する
  const { togglePlayPause } = usePlayControls(songs, "home");

  // 画面を閉じる
  const handleClose = useCallback(() => {
    close();
  }, [close]);

  // インデックス変更（スワイプ時）
  const handleIndexChange = useCallback(
    (index: number) => {
      setCurrentIndex(index);
    },
    [setCurrentIndex],
  );

  // フル再生ハンドラ
  const handlePlayFull = useStableCallback(async (song: Song) => {
    try {
      await togglePlayPause(song, undefined, "home");
      close();
    } catch (error) {
      console.error("Failed to play full song:", error);
      Toast.show({
        type: "error",
        text1: "再生できませんでした",
      });
    }
  });

  // 非表示の場合は何も表示しない
  if (!isVisible) {
    return null;
  }

  return (
    <View style={styles.container} testID="on-repeat-player">
      <StatusBar
        barStyle="light-content"
        translucent
        backgroundColor="transparent"
      />

      {/* 閉じるボタン */}
      <View style={styles.closeButtonContainer}>
        <TouchableOpacity
          style={styles.closeButton}
          onPress={handleClose}
          testID="close-button"
        >
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* 曲リスト */}
      <OnRepeatPlayerList
        songs={songs}
        currentIndex={currentIndex}
        onIndexChange={handleIndexChange}
        onPlayFull={handlePlayFull}
        isParentFocused={isVisible}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#000",
    zIndex: 1000,
  },
  closeButtonContainer: {
    position: "absolute",
    top: 50,
    left: 20,
    zIndex: 1001,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  closeButton: {
    width: 40,
    height: 40,
    justifyContent: "center",
    alignItems: "center",
  },
});
