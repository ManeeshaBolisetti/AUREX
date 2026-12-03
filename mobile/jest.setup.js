// Test setup: the safe-area wrapper normally waits for the phone to report its screen size,
// which never happens in tests. The library provides a ready-made stand-in.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// Phone storage does not exist in tests; the library provides a working in-memory stand-in.
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// The camera and the photo picker need a real phone. In tests the camera is an empty view that
// remembers its properties (so a test can "scan" a code), and the photo picker is a set of fakes.
jest.mock('expo-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  const state = { permission: { granted: true }, requestPermission: jest.fn(), lastProps: null };
  return {
    __state: state,
    useCameraPermissions: () => [state.permission, state.requestPermission],
    CameraView: (props) => {
      state.lastProps = props;
      return React.createElement(View, { testID: 'camera' });
    },
  };
});
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
