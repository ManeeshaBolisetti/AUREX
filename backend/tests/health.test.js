const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config/env');

// Starts the app on a random free port using a throwaway database file.
async function startTestApp(t, dbOverride, appOptions) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-test-'));
  const db = dbOverride || createDatabase(path.join(folder, 'test.sqlite'));
  const server = createApp(db, appOptions).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.destroy();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  return `http://127.0.0.1:${server.address().port}`;
}

test('GET /health reports a connected database with safety settings on', async (t) => {
  const baseUrl = await startTestApp(t);
  const response = await fetch(`${baseUrl}/health`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.database, 'connected');
  assert.equal(body.foreignKeys, true);
  assert.equal(body.journalMode, 'wal');
  assert.match(body.sqliteVersion, /^\d+\.\d+\.\d+/);
});

test('GET /health returns 503 and hides details when the database fails', async (t) => {
  const brokenDb = {
    raw: async () => {
      throw new Error('secret internal detail');
    },
    destroy: async () => {},
  };
  const baseUrl = await startTestApp(t, brokenDb);
  const response = await fetch(`${baseUrl}/health`);
  const text = await response.text();

  assert.equal(response.status, 503);
  assert.equal(JSON.parse(text).database, 'unavailable');
  assert.ok(!text.includes('secret internal detail'));
});

test('unknown pages return a 404 JSON message', async (t) => {
  const baseUrl = await startTestApp(t);
  const response = await fetch(`${baseUrl}/nothing-here`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found' });
});

test('config rejects an invalid port', () => {
  assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT must be/);
  assert.throws(() => loadConfig({ PORT: '70000' }), /PORT must be/);
  assert.equal(loadConfig({ PORT: '4000' }).port, 4000);
});
