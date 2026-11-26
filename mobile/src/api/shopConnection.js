import { checkHealth } from './health';
import { needsLocalNetworkPermission } from './localNetwork';

// Checks the shop computer. If the check fails and Android is blocking local
// network access, says so, so the screen can offer to fix it.
export async function checkShopConnection(url) {
  const result = await checkHealth(url);
  if (result.connected) return result;

  if (await needsLocalNetworkPermission()) {
    return {
      connected: false,
      needsPermission: true,
      message: 'Android is blocking this app from reaching devices on the shop Wi-Fi. Allow access below, then check again.',
    };
  }
  return result;
}
