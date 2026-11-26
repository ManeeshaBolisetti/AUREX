import { normalizeServerAddress } from '../src/api/serverAddress';

describe('normalizeServerAddress', () => {
  test('adds http:// and keeps the port', () => {
    expect(normalizeServerAddress('192.168.1.20:3000')).toEqual({ ok: true, url: 'http://192.168.1.20:3000' });
  });

  test('trims spaces and removes a trailing slash', () => {
    expect(normalizeServerAddress('  http://10.0.2.2:3000/  ')).toEqual({ ok: true, url: 'http://10.0.2.2:3000' });
  });

  test('accepts a computer name without a port', () => {
    expect(normalizeServerAddress('shop-pc')).toEqual({ ok: true, url: 'http://shop-pc' });
  });

  test.each(['', '   ', 'http://', '192.168.1.20:3000/health', 'not an address', '192.168.1.20:', 'ftp://192.168.1.20'])(
    'rejects "%s"',
    (input) => {
      const result = normalizeServerAddress(input);
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
    }
  );

  test('rejects ports outside 1-65535', () => {
    expect(normalizeServerAddress('192.168.1.20:0').ok).toBe(false);
    expect(normalizeServerAddress('192.168.1.20:70000').ok).toBe(false);
    expect(normalizeServerAddress('192.168.1.20:65535').ok).toBe(true);
  });
});
