const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');

// Starts the app with a fake built website folder.
async function startWithWebsite(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-site-'));
  const siteDir = path.join(folder, 'dist');
  fs.mkdirSync(siteDir);
  fs.writeFileSync(path.join(siteDir, 'index.html'), '<html><body>AUREX test page</body></html>');
  fs.writeFileSync(path.join(siteDir, 'app.js'), 'console.log("hello");');

  const db = createDatabase(path.join(folder, 'test.sqlite'));
  const server = createApp(db, { staticDir: siteDir }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.destroy();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  return `http://127.0.0.1:${server.address().port}`;
}

test('serves the website at / and its files', async (t) => {
  const baseUrl = await startWithWebsite(t);

  const home = await fetch(`${baseUrl}/`, { headers: { accept: 'text/html' } });
  assert.equal(home.status, 200);
  assert.match(await home.text(), /AUREX test page/);

  const script = await fetch(`${baseUrl}/app.js`);
  assert.equal(script.status, 200);
  assert.match(await script.text(), /hello/);
});

test('gives browsers the website for other page addresses, but API callers still get 404', async (t) => {
  const baseUrl = await startWithWebsite(t);

  const page = await fetch(`${baseUrl}/orders`, { headers: { accept: 'text/html' } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /AUREX test page/);

  const api = await fetch(`${baseUrl}/orders`, { headers: { accept: 'application/json' } });
  assert.equal(api.status, 404);
  assert.deepEqual(await api.json(), { error: 'Not found' });
});

test('/health still works when the website is served', async (t) => {
  const baseUrl = await startWithWebsite(t);
  const response = await fetch(`${baseUrl}/health`, { headers: { accept: 'text/html' } });

  assert.equal((await response.json()).status, 'ok');
});

test('works without a built website', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-nosite-'));
  const db = createDatabase(path.join(folder, 'test.sqlite'));
  const server = createApp(db, { staticDir: path.join(folder, 'missing') }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.destroy();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const response = await fetch(`http://127.0.0.1:${server.address().port}/`, { headers: { accept: 'text/html' } });
  assert.equal(response.status, 404);
});
