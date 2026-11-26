import { PermissionsAndroid, Platform } from 'react-native';

const LOCAL_NETWORK_PERMISSION = 'android.permission.ACCESS_LOCAL_NETWORK';
const REQUEST_TIMEOUT_MS = 45000;

// Android 17 and later ask the user before an app can talk to devices on the
// same Wi-Fi, such as the shop computer.
function appliesToThisPhone() {
  return Platform.OS === 'android' && Platform.Version >= 37;
}

// True when this phone has the rule and the user has not yet allowed access.
export async function needsLocalNetworkPermission() {
  if (!appliesToThisPhone()) return false;
  try {
    return !(await PermissionsAndroid.check(LOCAL_NETWORK_PERMISSION));
  } catch {
    return false;
  }
}

// Shows Android's permission question. Returns true only if the user allowed it.
// If the user refused for good, Android may not answer at all, so we stop waiting
// after a while and the screen offers "Open phone settings" instead.
export async function requestLocalNetworkAccess() {
  if (!appliesToThisPhone()) return true;
  try {
    const answer = await Promise.race([
      PermissionsAndroid.request(LOCAL_NETWORK_PERMISSION, {
        title: 'Connect to the shop computer',
        message: 'AUREX needs to reach the shop computer on your Wi-Fi network.',
        buttonPositive: 'Allow',
        buttonNegative: 'Not now',
      }),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), REQUEST_TIMEOUT_MS)),
    ]);
    return answer === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}
