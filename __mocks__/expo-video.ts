export const VideoView = 'VideoView';
export const useVideoPlayer = jest.fn(() => ({
  play: jest.fn(),
  pause: jest.fn(),
  replace: jest.fn(),
  loop: false,
  muted: false,
  keepScreenOnWhilePlaying: true,
  bufferOptions: {},
  duration: 0,
  currentTime: 0,
  addListener: jest.fn(() => ({ remove: jest.fn() })),
}));
export const setVideoCacheSizeAsync = jest.fn().mockResolvedValue(undefined);
export const clearVideoCacheAsync = jest.fn().mockResolvedValue(undefined);
