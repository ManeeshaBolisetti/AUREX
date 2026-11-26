import { checkShopConnection } from '../src/api/shopConnection';
import { checkHealth } from '../src/api/health';
import { needsLocalNetworkPermission } from '../src/api/localNetwork';

jest.mock('../src/api/health');
jest.mock('../src/api/localNetwork');

describe('checkShopConnection', () => {
  afterEach(() => jest.resetAllMocks());

  test('returns the health result when the connection works, without asking about permission', async () => {
    checkHealth.mockResolvedValue({ connected: true, info: { status: 'ok' } });

    const result = await checkShopConnection('http://10.0.2.2:3000');

    expect(checkHealth).toHaveBeenCalledWith('http://10.0.2.2:3000');
    expect(result.connected).toBe(true);
    expect(needsLocalNetworkPermission).not.toHaveBeenCalled();
  });

  test('flags the Android permission when the check fails and access was not allowed', async () => {
    checkHealth.mockResolvedValue({ connected: false, message: 'Cannot reach the shop computer.' });
    needsLocalNetworkPermission.mockResolvedValue(true);

    const result = await checkShopConnection('http://10.0.2.2:3000');

    expect(result.connected).toBe(false);
    expect(result.needsPermission).toBe(true);
    expect(result.message).toContain('Android is blocking');
  });

  test('keeps the normal message when access is allowed but the computer is unreachable', async () => {
    checkHealth.mockResolvedValue({ connected: false, message: 'Cannot reach the shop computer.' });
    needsLocalNetworkPermission.mockResolvedValue(false);

    const result = await checkShopConnection('http://10.0.2.2:3000');

    expect(result.message).toBe('Cannot reach the shop computer.');
    expect(result.needsPermission).toBeUndefined();
  });
});
