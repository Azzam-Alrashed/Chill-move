// Shared setup for the "app" jest project.
// Native storage modules have no JS implementation under jest, so swap in in-memory fakes.

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

jest.mock('expo-secure-store', () => {
  const mem = new Map();
  return {
    __esModule: true,
    __reset: () => mem.clear(),
    AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
    WHEN_UNLOCKED: 'WHEN_UNLOCKED',
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
    getItemAsync: jest.fn(async key => (mem.has(key) ? mem.get(key) : null)),
    setItemAsync: jest.fn(async (key, value) => {
      mem.set(key, value);
    }),
    deleteItemAsync: jest.fn(async key => {
      mem.delete(key);
    }),
  };
});
