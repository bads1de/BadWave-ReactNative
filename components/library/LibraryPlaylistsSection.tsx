import React, { memo, useCallback, useMemo } from "react";
import { View, StyleSheet, useWindowDimensions } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { ListMusic } from "lucide-react-native";
import PlaylistItem from "@/components/item/PlaylistItem";
import { LibraryEmptyState } from "@/components/library/LibraryEmptyState";
import { useContentBottomPadding } from "@/hooks/common/useContentBottomPadding";
import { COLORS } from "@/constants/theme";
import { Playlist } from "@/types";

interface LibraryPlaylistsSectionProps {
  playlists: Playlist[];
  onPlaylistPress: (playlist: Playlist) => void;
}

function LibraryPlaylistsSectionInner({
  playlists,
  onPlaylistPress,
}: LibraryPlaylistsSectionProps) {
  const { width: windowWidth } = useWindowDimensions();
  const playlistItemWidth = (windowWidth - 64) / 2;
  const bottomPadding = useContentBottomPadding();
  const keyExtractor = useCallback((item: Playlist) => item.id, []);

  const renderPlaylistItem = useCallback(
    ({ item }: { item: Playlist }) => (
      <PlaylistItem
        playlist={item}
        onPress={onPlaylistPress}
        width={playlistItemWidth}
      />
    ),
    [onPlaylistPress, playlistItemWidth],
  );

  const listContentStyle = useMemo(
    () => [styles.listContainer, { paddingBottom: bottomPadding }],
    [bottomPadding],
  );

  if (playlists.length === 0) {
    return (
      <LibraryEmptyState
        icon={
          <ListMusic
            size={48}
            color={COLORS.primary}
            strokeWidth={1}
            opacity={0.4}
          />
        }
        title="Blank Canvas"
        subtitle="Design your own musical journey. Create your first playlist to begin."
      />
    );
  }

  return (
    <View style={styles.contentArea}>
      <FlashList
        key="playlists"
        data={playlists}
        renderItem={renderPlaylistItem}
        numColumns={2}
        keyExtractor={keyExtractor}
        contentContainerStyle={listContentStyle}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  contentArea: {
    flex: 1,
  },
  listContainer: {
    paddingHorizontal: 12,
  },
});

export const LibraryPlaylistsSection = memo(LibraryPlaylistsSectionInner);

