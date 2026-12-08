const { setupDatabase } = require('./database');
const path = require('node:path');
const { createApp } = require('../../src/app');
const { hashPassword } = require('../../src/auth/passwords');
const { hashToken, newToken } = require('../../src/auth/tokens');

// Cheap password settings, so tests that create many users stay fast. Real accounts use the
// strong default (see src/auth/passwords.js).
const FAST_HASH = { N: 1024, r: 8, p: 1 };

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Starts the whole app on a throwaway database. The clock only moves when the test says so,
// which lets tests check expiry without waiting hours.
// With { backup: {...} } the backup routes are switched on; backups go to a folder inside the
// throwaway folder, and "externalDir" (optional) stands in for the external drive.
// With { ai: { llm } } the AI assistant uses the given fake model instead of Ollama.
async function startApp(t, { auth, backup, ai } = {}) {
  const ctx = await setupDatabase(t);
  const time = { now: new Date('2026-11-27T05:00:00.000Z') };
  const clock = () => new Date(time.now);

  const backupOptions = backup && { databaseFile: ctx.databaseFile, backupDir: path.join(ctx.folder, 'backups'), ...backup };
  const photoDir = path.join(ctx.folder, 'photos');
  const server = createApp(ctx.db, { auth: { clock, ...auth }, backup: backupOptions, photoDir, ai }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Sends a request and returns { status, body, headers }.
  async function api(method, path, { token, deviceKey, body, client, headers = {}, raw } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(deviceKey ? { 'x-device-key': deviceKey } : {}),
        ...(client ? { 'x-client': client } : {}),
        ...headers,
      },
      body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    return { status: response.status, body: parsed, headers: response.headers, text };
  }

  // Makes a staff account directly in the database.
  ctx.addUser = async ({ username, password = 'correct horse battery', displayName, mustChange = false, active = true } = {}) => {
    const row = {
      ...ctx.base(),
      username: username.toLowerCase(),
      display_name: displayName || username,
      password_hash: await hashPassword(password, FAST_HASH),
      must_change_password: mustChange ? 1 : 0,
      is_active: active ? 1 : 0,
    };
    await ctx.db('users').insert(row);
    return { ...row, password };
  };

  // Makes an approved computer directly in the database and returns its secret key.
  ctx.addDevice = async (name = 'Shop PC') => {
    const key = newToken();
    const row = { ...ctx.base(), name, key_hash: hashToken(key) };
    await ctx.db('devices').insert(row);
    return { id: row.id, key };
  };

  // Logs in and returns the session token.
  ctx.signIn = async (username, password = 'correct horse battery', options = {}) => {
    const result = await api('POST', '/api/auth/login', { body: { username, password }, ...options });
    if (result.status !== 200) throw new Error(`Sign in failed: ${result.status} ${result.text}`);
    return result.body.token;
  };

  return Object.assign(ctx, {
    api,
    baseUrl,
    time,
    clock,
    advance: (ms) => { time.now = new Date(time.now.getTime() + ms); },
    MINUTE,
    HOUR,
    DAY,
  });
}

module.exports = { startApp, FAST_HASH };
