// Test setup: the safe-area wrapper normally waits for the phone to report its screen size,
// which never happens in tests. The library provides a ready-made stand-in.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
