// Turns what a person typed into a clean server address, or explains what is wrong.
// Examples that work: "192.168.1.20:3000", "http://192.168.1.20:3000/", "10.0.2.2:3000".
const ADDRESS_PATTERN = /^(https?:\/\/)?([A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?)(:(\d{1,5}))?\/?$/i;

export function normalizeServerAddress(input) {
  const text = (input || '').trim();

  if (!text) {
    return { ok: false, error: 'Enter the shop computer address, for example 192.168.1.20:3000.' };
  }

  const match = ADDRESS_PATTERN.exec(text);
  if (!match) {
    return {
      ok: false,
      error: 'That does not look like an address. Use only the computer address and port, like 192.168.1.20:3000.',
    };
  }

  const scheme = (match[1] || 'http://').toLowerCase();
  const host = match[2];
  const port = match[5];

  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) {
    return { ok: false, error: 'The port must be a number from 1 to 65535.' };
  }

  return { ok: true, url: `${scheme}${host}${port ? `:${port}` : ''}` };
}
