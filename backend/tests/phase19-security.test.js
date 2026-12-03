const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { startApp } = require('./helpers/app');
const { listRoutes, fill, SAMPLE_ID } = require('./helpers/routes');
const { createApp } = require('../src/app');

const routes = listRoutes();
const isRead = (route) => route.verb === 'GET';

async function setup(t, options = { backup: {} }) {
  const app = await startApp(t, options);
  const priya = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const device = await app.addDevice('Shop PC');
  const token = await app.signIn('priya', priya.password);
  app.computer = { token, deviceKey: device.key };
  app.deviceRow = device;
  app.priya = priya;
  return app;
}

test('the route list is complete, and only the login route is open to everyone', () => {
  assert.ok(routes.length >= 80, `found ${routes.length} routes`);
  assert.deepEqual(routes.filter((route) => route.guard === 'public').map((route) => `${route.verb} ${route.pattern}`), ['POST /api/auth/login']);
  const files = fs.readdirSync(path.join(__dirname, '..', 'src', 'routes')).filter((name) => name.endsWith('.js'));
  for (const file of files) assert.ok(routes.some((route) => route.file === file), `${file} has routes in the list`);
});

test('every protected route refuses a request that is not signed in, whatever the data', async (t) => {
  const app = await setup(t);
  for (const route of routes.filter((entry) => entry.guard !== 'public')) {
    const url = fill(route.pattern);
    const noToken = await app.api(route.verb, url, { body: route.verb === 'GET' ? undefined : {} });
    assert.equal(noToken.status, 401, `${route.verb} ${url} without a sign-in`);
    assert.equal(noToken.body.code, 'SIGN_IN_REQUIRED', `${route.verb} ${url}`);

    // A computer key alone is not enough: the person must be signed in too.
    const keyOnly = await app.api(route.verb, url, { deviceKey: app.computer.deviceKey, body: route.verb === 'GET' ? undefined : {} });
    assert.equal(keyOnly.status, 401, `${route.verb} ${url} with only a computer key`);

    const made = await app.api(route.verb, url, { token: 'a-made-up-token-that-is-long-enough-to-look-real', body: route.verb === 'GET' ? undefined : {} });
    assert.equal(made.status, 401, `${route.verb} ${url} with a made-up token`);
  }
});

test('every computer-only route refuses a signed-in phone, a switched-off computer and a made-up key', async (t) => {
  const app = await setup(t);
  const other = await app.addUser({ username: 'rohan' });
  const phone = { token: await app.signIn('rohan', other.password) };
  const body = (route) => (route.verb === 'GET' ? undefined : {});

  for (const route of routes.filter((entry) => entry.guard === 'computer')) {
    const url = fill(route.pattern);
    for (const [who, credentials] of [['a phone', phone], ['a made-up key', { token: phone.token, deviceKey: 'not-a-real-computer-key-not-a-real-computer-key' }]]) {
      const answer = await app.api(route.verb, url, { ...credentials, body: body(route) });
      assert.equal(answer.status, 403, `${route.verb} ${url} from ${who}`);
      assert.equal(answer.body.code, 'COMPUTER_NOT_APPROVED', `${route.verb} ${url} from ${who}`);
    }
    // A client may claim to be a computer; only the secret key counts.
    const claimed = await app.api(route.verb, url, { ...phone, client: 'computer', headers: { 'user-agent': 'AUREX Computer' }, body: body(route) });
    assert.equal(claimed.status, 403, `${route.verb} ${url} from a phone that says it is a computer`);
  }

  // Switch the computer off: it stops working for everything computer-only.
  await app.api('POST', `/api/devices/${app.deviceRow.id}/revoke`, { ...app.computer, body: {} }).then((answer) => assert.equal(answer.status, 200));
  for (const route of routes.filter((entry) => entry.guard === 'computer')) {
    const answer = await app.api(route.verb, fill(route.pattern), { ...app.computer, body: body(route) });
    assert.equal(answer.status, 403, `${route.verb} ${route.pattern} from a switched-off computer`);
  }
});

test('a person who must change their password can use nothing else until they do', async (t) => {
  const app = await setup(t);
  const fresh = await app.addUser({ username: 'newbie', mustChange: true });
  const token = await app.signIn('newbie', fresh.password);

  for (const route of routes.filter((entry) => entry.guard === 'login' || entry.guard === 'computer')) {
    const answer = await app.api(route.verb, fill(route.pattern), { token, deviceKey: app.computer.deviceKey, body: route.verb === 'GET' ? undefined : {} });
    assert.equal(answer.status, 403, `${route.verb} ${route.pattern}`);
    assert.equal(answer.body.code, 'PASSWORD_CHANGE_REQUIRED', `${route.verb} ${route.pattern}`);
  }
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 200, 'they can still see who they are');
});

test('no request, however odd, makes the backend fail with a server error', async (t) => {
  const app = await setup(t);
  const skip = new Set(['POST /api/auth/logout']);
  const queries = [
    '', '?from=2026-13-45&to=abc', '?limit=-1&offset=x', '?limit=99999999999', '?q=%27%20OR%201%3D1--', '?search=%00', '?status[]=1&status[]=2', '?from=2026-11-30&to=2026-11-01',
    '?group=week', '?includeCancelled=maybe', `?customerId=${SAMPLE_ID}`, '?customerId=zzz', '?metal=\'; drop table customers;--', `?${'a'.repeat(3000)}=1`,
  ];
  const bodies = [
    '{}', '[]', 'null', '"text"', '123', 'true', '{"idempotencyKey":123,"expectedVersion":"x","amountPaise":1e308,"weightMg":-1}', '{"a":{"b":{"c":{"d":[1,2,3]}}}}',
    JSON.stringify({ idempotencyKey: SAMPLE_ID, name: 'x'.repeat(5000), description: '\u0000\u202e emoji \ud83d\udc8d', amountPaise: 9007199254740993, expectedVersion: 1 }),
    '{"lines":[],"items":[],"customerId":"x"}', `{"lines":[{"kind":"item","itemId":"${SAMPLE_ID}"}],"customerId":"${SAMPLE_ID}","idempotencyKey":"${SAMPLE_ID}"}`, '{not json', '',
  ];
  const ids = [SAMPLE_ID, 'not-a-uuid', '%00', '..%2F..%2Fsecret', '9'.repeat(60)];
  const problems = [];

  for (const route of routes) {
    if (skip.has(`${route.verb} ${route.pattern}`)) continue;
    const idValues = route.pattern.includes(':') ? ids : [SAMPLE_ID];
    for (const id of idValues) {
      const url = fill(route.pattern, { id, itemId: id, code: id });
      const calls = isRead(route)
        ? queries.map((query) => app.api('GET', `${url}${query}`, app.computer))
        : bodies.map((body) => app.api(route.verb, url, { ...app.computer, raw: body }));
      for (const answer of await Promise.all(calls)) {
        if (answer.status >= 500) problems.push(`${route.verb} ${url} -> ${answer.status} ${answer.text.slice(0, 120)}`);
      }
    }
  }
  assert.deepEqual(problems, []);
  assert.equal((await app.api('GET', '/api/auth/me', app.computer)).status, 200, 'the session is still fine afterwards');
});

test('search boxes treat quotes and SQL words as ordinary text', async (t) => {
  const app = await setup(t);
  await app.addCustomer({ name: 'Asha Verma', mobile: '9876543210' });
  await app.addCustomer({ name: "D'Souza", mobile: '9000000001' });
  const search = async (text) => (await app.api('GET', `/api/customers?search=${encodeURIComponent(text)}`, app.computer)).body.customers.map((customer) => customer.name);

  assert.deepEqual(await search("' OR '1'='1"), []);
  assert.deepEqual(await search('x\'; DROP TABLE customers; --'), []);
  assert.deepEqual(await search("D'Souza"), ["D'Souza"]);
  assert.deepEqual(await search('%'), [], 'a percent sign is not a wildcard');
  assert.deepEqual(await search('_____'), [], 'an underscore is not a wildcard');
  assert.equal((await app.db('customers').count({ n: '*' }).first()).n, 2);

  const audit = await app.api('GET', `/api/audit?search=${encodeURIComponent("' OR 1=1 --")}`, app.computer);
  assert.deepEqual(audit.body.entries, []);
});

test('answers never contain password hashes, keys, tokens or pairing codes', async (t) => {
  const app = await setup(t);
  const code = (await app.api('POST', '/api/devices/pairing-codes', { ...app.computer, body: {} })).body.code;
  const colleague = await app.addUser({ username: 'rohan', displayName: 'Rohan Das' });
  await app.api('POST', '/api/users', { ...app.computer, body: { username: 'meera', displayName: 'Meera', password: 'Another long password 1' } });
  await app.api('POST', `/api/users/${colleague.id}/reset-password`, { ...app.computer, body: { password: 'Brand new password 22' } });
  await app.api('POST', '/api/auth/change-password', { ...app.computer, body: { currentPassword: app.priya.password, newPassword: 'A third long password 3' } });

  const secrets = [app.computer.token, app.computer.deviceKey, 'Another long password 1', 'Brand new password 22', 'A third long password 3', app.priya.password];
  if (code) secrets.push(code);
  const forbidden = [/password_hash/i, /passwordHash/, /key_hash/i, /keyHash/, /token_hash/i, /tokenHash/, /scrypt/i, /code_hash/i];

  const looked = [];
  for (const url of ['/api/users', '/api/devices', '/api/auth/me', '/api/audit?limit=500', '/api/audit/choices']) {
    const answer = await app.api('GET', url, app.computer);
    looked.push([url, answer.text]);
  }
  for (const [url, text] of looked) {
    for (const secret of secrets) assert.ok(!text.includes(secret), `${url} must not contain a secret`);
    for (const pattern of forbidden) assert.ok(!pattern.test(text), `${url} must not match ${pattern}`);
  }

  const auditText = JSON.stringify(await app.db('audit_logs').select('previous_values', 'new_values', 'device_info', 'action'));
  for (const secret of secrets) assert.ok(!auditText.includes(secret), 'the audit history must not contain a secret');
  assert.ok(!/scrypt/i.test(auditText));

  const dump = JSON.stringify(await app.db('login_attempts').select('*'));
  for (const secret of [app.priya.password, 'Another long password 1']) assert.ok(!dump.includes(secret), 'login attempts never keep a password');
});

test('requests from other websites are not allowed, and body limits are enforced', async (t) => {
  const app = await setup(t);
  const health = await app.api('GET', '/api/auth/me', { ...app.computer, headers: { origin: 'https://evil.example' } });
  assert.equal(health.headers.get('access-control-allow-origin'), null, 'no cross-site permission is given');
  const preflight = await fetch(`${app.baseUrl}/api/customers`, { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);

  const tooBig = await app.api('POST', '/api/customers', { ...app.computer, raw: JSON.stringify({ name: 'x'.repeat(150_000) }) });
  assert.equal(tooBig.status, 413);
  const notJson = await app.api('POST', '/api/customers', { ...app.computer, raw: '{oops' });
  assert.equal(notJson.status, 400);

  // The large photo upload still needs a sign-in before anything is read.
  const anonymous = await app.api('POST', `/api/items/${SAMPLE_ID}/photo`, { raw: JSON.stringify({ image: 'x'.repeat(200_000) }) });
  assert.equal(anonymous.status, 401);
});

test('the website folder cannot be escaped to read other files', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-static-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(folder, 'site'));
  fs.writeFileSync(path.join(folder, 'site', 'index.html'), '<html>shop</html>');
  fs.writeFileSync(path.join(folder, 'secret.txt'), 'TOP SECRET');

  const app = await startApp(t);
  const server = createApp(app.db, { staticDir: path.join(folder, 'site') }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const get = (requestPath) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: requestPath, headers: { accept: 'text/plain' } }, (response) => {
      let text = '';
      response.on('data', (chunk) => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, text }));
    }).on('error', reject);
  });
  for (const attempt of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/%2e%2e%2fsecret.txt']) {
    const answer = await get(attempt);
    assert.ok(!answer.text.includes('TOP SECRET'), `${attempt} must not reveal the file`);
  }
  assert.equal((await get('/index.html')).text, '<html>shop</html>');
});

test('the database file is never served, and error messages do not reveal internals', async (t) => {
  const app = await setup(t);
  for (const url of ['/shopmanager.sqlite', '/database/shopmanager.sqlite', '/.env', '/backend/.env', '/package.json']) {
    const answer = await app.api('GET', url, { ...app.computer, headers: { accept: 'text/html' } });
    assert.ok(![200].includes(answer.status) || !/SQLite format|DATABASE_FILE|dependencies/.test(answer.text), `${url} must not be served`);
  }
  const broken = await app.api('GET', '/api/customers/zzz', app.computer);
  assert.ok(!/better-sqlite|knex|node_modules|C:\\/i.test(broken.text), 'no file paths or library names in errors');
});
