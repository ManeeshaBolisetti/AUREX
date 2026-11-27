const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword } = require('../src/auth/passwords');
const { newToken, hashToken, newPairingCode, normalizePairingCode } = require('../src/auth/tokens');
const { startApp, FAST_HASH } = require('./helpers/app');
const { stripControlCodes } = require('../src/scripts/prompt');

test('passwords are stored as salted scrypt hashes and checked safely', async () => {
  const stored = await hashPassword('my secret pass', FAST_HASH);

  assert.match(stored, /^scrypt\$1024\$8\$1\$/);
  assert.ok(!stored.includes('my secret pass'));
  assert.equal(await verifyPassword('my secret pass', stored), true);
  assert.equal(await verifyPassword('my secret pasS', stored), false);
  assert.equal(await verifyPassword('', stored), false);
  assert.notEqual(stored, await hashPassword('my secret pass', FAST_HASH), 'each hash uses its own salt');

  for (const broken of [null, undefined, '', 'plain text', 'scrypt$1$2$3', 'bcrypt$a$b$c$d$e']) {
    assert.equal(await verifyPassword('my secret pass', broken), false);
  }
});

test('tokens are long and random, and pairing codes are easy to type', () => {
  assert.notEqual(newToken(), newToken());
  assert.ok(newToken().length >= 43);
  assert.match(hashToken('abc'), /^[0-9a-f]{64}$/);

  for (let i = 0; i < 200; i += 1) {
    assert.match(newPairingCode(), /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  }
  assert.equal(normalizePairingCode(' k7p2 9xqm '), 'K7P29XQM');
  assert.equal(normalizePairingCode('K7P2-9XQM'), 'K7P29XQM');
});

test('passwords typed or pasted in a terminal never keep invisible control codes', () => {
  assert.equal(stripControlCodes('MyPass#2026ab'), 'MyPass#2026ab');
  assert.equal(stripControlCodes('\u001b[200~MyPass#2026ab\u001b[201~'), 'MyPass#2026ab', 'pasted text');
  assert.equal(stripControlCodes('abc\u001b[Dd\u001b[C'), 'abcd', 'arrow keys');
  assert.equal(stripControlCodes('p\u001b[1;5Cw'), 'pw', 'Ctrl+arrow');
});

test('login: a correct password gives a session, and the secrets are not stored in plain text', async (t) => {
  const app = await startApp(t);
  const user = await app.addUser({ username: 'Priya', displayName: 'Priya Sharma' });

  const login = await app.api('POST', '/api/auth/login', { body: { username: 'PRIYA', password: user.password } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.username, 'priya');
  assert.equal(login.body.user.displayName, 'Priya Sharma');
  assert.equal(login.body.user.mustChangePassword, false);
  assert.equal(login.body.computerApproved, false);
  assert.ok(login.body.token.length >= 43);
  assert.ok(!login.text.includes('scrypt$'), 'the password hash is never sent');

  const session = await app.db('sessions').first();
  assert.equal(session.token_hash, hashToken(login.body.token));
  assert.notEqual(session.token_hash, login.body.token);
  assert.equal(session.client_type, 'computer');
  assert.equal(new Date(login.body.expiresAt) - app.time.now, 8 * app.HOUR);

  const me = await app.api('GET', '/api/auth/me', { token: login.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, user.id);
  assert.equal(me.body.computerApproved, false);

  assert.ok((await app.db('users').where({ id: user.id }).first()).last_login_at);
  const audit = await app.db('audit_logs').where({ action: 'login' }).first();
  assert.equal(audit.user_id, user.id);
  assert.equal(audit.module, 'auth');
});

test('login: wrong password, unknown user, switched-off user and the system user all get the same answer', async (t) => {
  const app = await startApp(t);
  const priya = await app.addUser({ username: 'priya' });
  await app.addUser({ username: 'old.staff', active: false });

  const attempts = [
    { username: 'priya', password: 'wrong password' },
    { username: 'nobody', password: 'correct horse battery' },
    { username: 'old.staff', password: 'correct horse battery' },
    { username: 'system', password: 'anything at all' },
    { username: 'system', password: '' },
  ];
  for (const body of attempts) {
    const result = await app.api('POST', '/api/auth/login', { body });
    if (body.password === '') {
      assert.equal(result.status, 400);
    } else {
      assert.equal(result.status, 401, JSON.stringify(body));
      assert.deepEqual(result.body, { error: 'Wrong username or password.' });
    }
  }
  assert.equal((await app.db('sessions')).length, 0);

  const bad = await app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'nope nope' } });
  assert.equal(bad.status, 401);
  assert.ok((await app.db('audit_logs').where({ action: 'login_failed', user_id: priya.id })).length >= 2);
  // Failures for names that do not exist are counted but not written to the audit history.
  assert.equal((await app.db('login_attempts').where({ username: 'nobody' })).length, 1);
  assert.equal((await app.db('audit_logs').where({ module: 'auth' }).whereRaw("new_values like '%nobody%'")).length, 0);
});

test('login: requests with missing or bad data are refused with a clear message', async (t) => {
  const app = await startApp(t);

  assert.equal((await app.api('POST', '/api/auth/login', { body: {} })).status, 400);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'a' } })).status, 400);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 5, password: 'x' } })).status, 400);
  const badJson = await app.api('POST', '/api/auth/login', { raw: '{not json' });
  assert.equal(badJson.status, 400);
  assert.deepEqual(badJson.body, { error: 'The request was not valid JSON.' });
  const huge = await app.api('POST', '/api/auth/login', { raw: JSON.stringify({ username: 'a', password: 'x'.repeat(200000) }) });
  assert.equal(huge.status, 413);
});

test('lockout: 10 wrong passwords in a row lock the username for 5 minutes, even for the right password', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const wrong = () => app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'not the password' } });

  for (let i = 1; i <= 9; i += 1) assert.equal((await wrong()).status, 401, `attempt ${i}`);
  const tenth = await wrong();
  assert.equal(tenth.status, 429);
  assert.match(tenth.body.error, /Try again in 5 minutes/);
  assert.equal(tenth.body.retryAfterSeconds, 300);

  const withRightPassword = await app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'correct horse battery' } });
  assert.equal(withRightPassword.status, 429);
  assert.equal((await app.db('login_attempts')).length, 10, 'blocked attempts are not counted again');
  assert.equal((await app.db('audit_logs').where({ action: 'account_locked' })).length, 1);

  app.advance(4 * app.MINUTE);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'correct horse battery' } })).status, 429);
  app.advance(61 * 1000);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'correct horse battery' } })).status, 200);
});

test('lockout: it also applies to names that do not exist, so the answer does not reveal real names', async (t) => {
  const app = await startApp(t);
  const wrong = () => app.api('POST', '/api/auth/login', { body: { username: 'ghost', password: 'whatever it is' } });

  for (let i = 1; i <= 9; i += 1) assert.equal((await wrong()).status, 401);
  assert.equal((await wrong()).status, 429);
});

test('lockout: a correct login starts the count again, and repeated wrong passwords lock again', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const wrong = () => app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'not the password' } });
  const right = () => app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'correct horse battery' } });

  for (let i = 0; i < 9; i += 1) await wrong();
  assert.equal((await right()).status, 200);
  for (let i = 0; i < 9; i += 1) assert.equal((await wrong()).status, 401, 'the count restarted');

  assert.equal((await wrong()).status, 429);
  app.advance(6 * app.MINUTE);
  // After the lock ends, 10 more wrong tries are allowed before the next lock.
  for (let i = 1; i <= 9; i += 1) assert.equal((await wrong()).status, 401, `after lock, attempt ${i}`);
  assert.equal((await wrong()).status, 429);
});

test('sessions: a computer is logged out after 8 hours idle, but activity keeps it going', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya');

  app.advance(7 * app.HOUR);
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 200);
  app.advance(7 * app.HOUR);
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 200, 'activity moved the idle limit');

  app.advance(8 * app.HOUR + app.MINUTE);
  const expired = await app.api('GET', '/api/auth/me', { token });
  assert.equal(expired.status, 401);
  assert.equal(expired.body.code, 'SIGN_IN_REQUIRED');
});

test('sessions: a computer session also ends after 24 hours in total, however active', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya');

  for (let i = 0; i < 3; i += 1) {
    app.advance(7 * app.HOUR);
    assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 200);
  }
  app.advance(4 * app.HOUR);
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 401);
});

test('sessions: a phone stays logged in for up to 30 days', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya', undefined, { client: 'mobile' });
  assert.equal((await app.db('sessions').first()).client_type, 'mobile');

  app.advance(29 * app.DAY);
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 200);
  app.advance(2 * app.DAY);
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 401);
});

test('logout ends the session and is recorded', async (t) => {
  const app = await startApp(t);
  const user = await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya');

  assert.equal((await app.api('POST', '/api/auth/logout', { token })).status, 200);
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 401);
  const session = await app.db('sessions').first();
  assert.equal(session.revoked_reason, 'logout');
  assert.equal((await app.db('audit_logs').where({ action: 'logout', user_id: user.id })).length, 1);
});

test('protected pages need a login: no token, a made-up token or an ended session are all refused', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya');

  for (const path of ['/api/auth/me', '/api/users', '/api/devices']) {
    assert.equal((await app.api('GET', path)).status, 401, path);
    assert.equal((await app.api('GET', path, { token: 'made-up-token' })).status, 401, path);
    assert.equal((await app.api('GET', path, { headers: { authorization: `Basic ${token}` } })).status, 401, path);
  }
  await app.api('POST', '/api/auth/logout', { token });
  assert.equal((await app.api('GET', '/api/auth/me', { token })).status, 401);
});

test('computer-only: a logged-in person without an approved computer is refused', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya');

  const attempts = [
    ['GET', '/api/users'],
    ['POST', '/api/users'],
    ['GET', '/api/devices'],
    ['POST', '/api/devices/pairing-codes'],
  ];
  for (const [method, path] of attempts) {
    const result = await app.api(method, path, { token, body: method === 'POST' ? {} : undefined });
    assert.equal(result.status, 403, path);
    assert.equal(result.body.code, 'COMPUTER_NOT_APPROVED');
  }

  // Claiming to be a computer, or sending a made-up key, does not help.
  assert.equal((await app.api('GET', '/api/users', { token, client: 'computer' })).status, 403);
  assert.equal((await app.api('GET', '/api/users', { token, deviceKey: 'made-up-key' })).status, 403);
  assert.equal((await app.api('GET', '/api/users', { token, headers: { 'x-forwarded-for': '127.0.0.1', host: 'localhost' } })).status, 403);
});

test('computer-only: an approved computer works, and stops working when it is switched off', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const device = await app.addDevice('Shop PC');
  const token = await app.signIn('priya');

  const ok = await app.api('GET', '/api/users', { token, deviceKey: device.key });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.users.map((user) => user.username), ['priya']);

  const me = await app.api('GET', '/api/auth/me', { token, deviceKey: device.key });
  assert.equal(me.body.computerApproved, true);
  assert.equal(me.body.computerName, 'Shop PC');
  const login = await app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'correct horse battery' }, deviceKey: device.key });
  assert.equal(login.body.computerApproved, true);

  assert.equal((await app.api('POST', `/api/devices/${device.id}/revoke`, { token, deviceKey: device.key })).status, 200);
  const after = await app.api('GET', '/api/users', { token, deviceKey: device.key });
  assert.equal(after.status, 403);
  assert.equal((await app.api('GET', '/api/auth/me', { token, deviceKey: device.key })).body.computerApproved, false);
});

test('approving a computer: a one-time code from an approved computer, entered on the new one', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  await app.addUser({ username: 'asha' });
  const shopPc = await app.addDevice('Shop PC');
  const priya = await app.signIn('priya');
  const asha = await app.signIn('asha');

  const created = await app.api('POST', '/api/devices/pairing-codes', { token: priya, deviceKey: shopPc.key });
  assert.equal(created.status, 201);
  assert.match(created.body.code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(new Date(created.body.expiresAt) - app.time.now, 10 * app.MINUTE);

  const stored = await app.db('device_pairing_codes').first();
  assert.notEqual(stored.code_hash, created.body.code);
  assert.ok(!JSON.stringify(stored).includes(created.body.code.replace('-', '')));

  // The code must be entered by a logged-in person.
  assert.equal((await app.api('POST', '/api/devices/pair', { body: { code: created.body.code } })).status, 401);

  const typed = created.body.code.toLowerCase().replace('-', ' ');
  const paired = await app.api('POST', '/api/devices/pair', { token: asha, body: { code: typed, name: 'Laptop' } });
  assert.equal(paired.status, 201);
  assert.equal(paired.body.device.name, 'Laptop');
  assert.ok(paired.body.deviceKey.length >= 43);

  const device = await app.db('devices').where({ name: 'Laptop' }).first();
  assert.equal(device.key_hash, hashToken(paired.body.deviceKey));
  assert.equal(device.created_by, (await app.db('users').where({ username: 'asha' }).first()).id);

  const withKey = await app.api('GET', '/api/devices', { token: asha, deviceKey: paired.body.deviceKey });
  assert.equal(withKey.status, 200);
  assert.deepEqual(withKey.body.devices.map((item) => item.name).sort(), ['Laptop', 'Shop PC']);
  assert.ok(!JSON.stringify(withKey.body).includes('key_hash'));

  // The code cannot be used twice.
  const again = await app.api('POST', '/api/devices/pair', { token: asha, body: { code: created.body.code } });
  assert.equal(again.status, 400);

  const actions = (await app.db('audit_logs').where({ module: 'devices' })).map((row) => row.action);
  assert.deepEqual(actions.sort(), ['device_approved', 'pairing_code_created', 'pairing_failed']);
});

test('approving a computer: expired codes fail, and guessing codes is slowed down', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const shopPc = await app.addDevice();
  const token = await app.signIn('priya');

  const expired = await app.api('POST', '/api/devices/pairing-codes', { token, deviceKey: shopPc.key });
  app.advance(10 * app.MINUTE + 1000);
  const late = await app.api('POST', '/api/devices/pair', { token: await app.signIn('priya'), body: { code: expired.body.code } });
  assert.equal(late.status, 400);

  const fresh = await app.api('POST', '/api/devices/pairing-codes', { token, deviceKey: shopPc.key });
  const sessionToken = await app.signIn('priya');
  // The expired code above already counted as one wrong code, so four more reach the limit of five.
  for (let i = 0; i < 4; i += 1) {
    assert.equal((await app.api('POST', '/api/devices/pair', { token: sessionToken, body: { code: 'AAAA-BBBB' } })).status, 400);
  }
  assert.equal((await app.api('POST', '/api/devices/pair', { token: sessionToken, body: { code: 'AAAA-BBBB' } })).status, 429);
  assert.equal((await app.api('POST', '/api/devices/pair', { token: sessionToken, body: { code: fresh.body.code } })).status, 429);
  assert.equal((await app.api('POST', '/api/devices/pair', { token: sessionToken, body: { code: 'short' } })).status, 429);
});

test('staff: adding a person, and they must choose their own password at first login', async (t) => {
  const app = await startApp(t);
  const priya = await app.addUser({ username: 'priya' });
  const device = await app.addDevice();
  const token = await app.signIn('priya');

  const created = await app.api('POST', '/api/users', { token, deviceKey: device.key, body: { username: 'Asha.K', displayName: 'Asha K', password: 'temporary pass' } });
  assert.equal(created.status, 201);

  const row = await app.db('users').where({ username: 'asha.k' }).first();
  assert.equal(row.username, 'asha.k');
  assert.equal(row.created_by, priya.id);
  assert.equal(row.must_change_password, 1);
  assert.match(row.password_hash, /^scrypt\$/);
  assert.ok(!created.text.includes('scrypt'));
  const audit = await app.db('audit_logs').where({ action: 'user_created' }).first();
  assert.equal(audit.user_id, priya.id);
  assert.ok(!audit.new_values.includes('temporary pass'));

  const login = await app.api('POST', '/api/auth/login', { body: { username: 'asha.k', password: 'temporary pass' } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.mustChangePassword, true);
  const ashaToken = login.body.token;

  // Until the password is changed, only these pages work.
  const blocked = await app.api('GET', '/api/users', { token: ashaToken, deviceKey: device.key });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await app.api('GET', '/api/auth/me', { token: ashaToken })).status, 200);

  const wrongCurrent = await app.api('POST', '/api/auth/change-password', { token: ashaToken, body: { currentPassword: 'not it', newPassword: 'my own new pass' } });
  assert.equal(wrongCurrent.status, 400);
  const same = await app.api('POST', '/api/auth/change-password', { token: ashaToken, body: { currentPassword: 'temporary pass', newPassword: 'temporary pass' } });
  assert.equal(same.status, 400);
  const short = await app.api('POST', '/api/auth/change-password', { token: ashaToken, body: { currentPassword: 'temporary pass', newPassword: 'short' } });
  assert.equal(short.status, 400);
  const sameAsName = await app.api('POST', '/api/auth/change-password', { token: ashaToken, body: { currentPassword: 'temporary pass', newPassword: 'my own new pass' } });
  assert.equal(sameAsName.status, 200);

  assert.equal((await app.api('GET', '/api/users', { token: ashaToken, deviceKey: device.key })).status, 200);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'asha.k', password: 'temporary pass' } })).status, 401);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'asha.k', password: 'my own new pass' } })).body.user.mustChangePassword, false);
  assert.equal((await app.db('audit_logs').where({ action: 'password_changed' })).length, 1);
});

test('staff: bad usernames, weak passwords and duplicate names are refused', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const device = await app.addDevice();
  const token = await app.signIn('priya');
  const add = (body) => app.api('POST', '/api/users', { token, deviceKey: device.key, body });
  const good = { username: 'asha', displayName: 'Asha', password: 'temporary pass' };

  assert.equal((await add({ ...good, username: 'a' })).status, 400);
  assert.equal((await add({ ...good, username: 'has space' })).status, 400);
  assert.equal((await add({ ...good, username: 'x'.repeat(31) })).status, 400);
  assert.equal((await add({ ...good, displayName: '   ' })).status, 400);
  const weak = await add({ ...good, password: 'short' });
  assert.equal(weak.status, 400);
  assert.match(weak.body.error, /at least 8 characters/);
  assert.equal((await add({ ...good, password: 'x'.repeat(129) })).status, 400);
  const sameAsUsername = await add({ ...good, username: 'ashakumar', password: 'AshaKumar' });
  assert.equal(sameAsUsername.status, 400);
  assert.match(sameAsUsername.body.error, /same as the username/);
  assert.equal((await add(good)).status, 201);
  const duplicate = await add({ ...good, username: 'ASHA' });
  assert.equal(duplicate.status, 409);
  assert.equal((await add({ ...good, username: 'PRIYA' })).status, 409);
  assert.equal((await app.db('users').where({ is_system: 0 })).length, 2);
});

test('staff: resetting a password ends that person\'s logins and forces a new password', async (t) => {
  const app = await startApp(t);
  const priya = await app.addUser({ username: 'priya' });
  const asha = await app.addUser({ username: 'asha' });
  const device = await app.addDevice();
  const token = await app.signIn('priya');
  const ashaToken = await app.signIn('asha');

  const own = await app.api('POST', `/api/users/${priya.id}/reset-password`, { token, deviceKey: device.key, body: { newPassword: 'another pass 1' } });
  assert.equal(own.status, 400);
  assert.equal((await app.api('POST', `/api/users/${asha.id}/reset-password`, { token, deviceKey: device.key, body: { newPassword: 'short' } })).status, 400);
  assert.equal((await app.api('POST', '/api/users/not-an-id/reset-password', { token, deviceKey: device.key, body: { newPassword: 'another pass 1' } })).status, 400);
  assert.equal((await app.api('POST', `/api/users/${app.user.id}/reset-password`, { token, deviceKey: device.key, body: { newPassword: 'another pass 1' } })).status, 404, 'the system user cannot be managed');

  const reset = await app.api('POST', `/api/users/${asha.id}/reset-password`, { token, deviceKey: device.key, body: { newPassword: 'another pass 1' } });
  assert.equal(reset.status, 200);

  assert.equal((await app.api('GET', '/api/auth/me', { token: ashaToken })).status, 401, 'her old login ended');
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'asha', password: 'correct horse battery' } })).status, 401);
  const login = await app.api('POST', '/api/auth/login', { body: { username: 'asha', password: 'another pass 1' } });
  assert.equal(login.body.user.mustChangePassword, true);
  const audit = await app.db('audit_logs').where({ action: 'password_reset' }).first();
  assert.equal(audit.record_id, asha.id);
  assert.ok(!audit.new_values.includes('another pass'));
});

test('staff: changing your own password ends your other logins but not the current one', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  const first = await app.signIn('priya');
  const second = await app.signIn('priya', undefined, { client: 'mobile' });

  const changed = await app.api('POST', '/api/auth/change-password', { token: first, body: { currentPassword: 'correct horse battery', newPassword: 'a brand new pass' } });
  assert.equal(changed.status, 200);
  assert.equal((await app.api('GET', '/api/auth/me', { token: first })).status, 200);
  assert.equal((await app.api('GET', '/api/auth/me', { token: second })).status, 401);
});

test('staff: switching a person off ends their logins, and you cannot switch yourself off', async (t) => {
  const app = await startApp(t);
  const priya = await app.addUser({ username: 'priya' });
  const asha = await app.addUser({ username: 'asha' });
  const device = await app.addDevice();
  const token = await app.signIn('priya');
  const ashaToken = await app.signIn('asha');
  const call = (action, id) => app.api('POST', `/api/users/${id}/${action}`, { token, deviceKey: device.key });

  assert.equal((await call('deactivate', priya.id)).status, 400, 'not yourself');
  assert.equal((await call('deactivate', asha.id)).status, 200);
  assert.equal((await app.api('GET', '/api/auth/me', { token: ashaToken })).status, 401);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'asha', password: 'correct horse battery' } })).status, 401);
  assert.equal((await call('deactivate', asha.id)).status, 200, 'doing it twice changes nothing');
  assert.equal((await app.db('audit_logs').where({ action: 'user_deactivated' })).length, 1);

  assert.equal((await app.db('users').where({ id: asha.id }).first()).is_active, 0);
  assert.equal((await call('activate', asha.id)).status, 200);
  assert.equal((await app.api('POST', '/api/auth/login', { body: { username: 'asha', password: 'correct horse battery' } })).status, 200);
});

test('the audit history never contains passwords, session tokens or computer keys', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya', password: 'very secret one' });
  const shopPc = await app.addDevice();
  const token = await app.signIn('priya', 'very secret one');
  const code = (await app.api('POST', '/api/devices/pairing-codes', { token, deviceKey: shopPc.key })).body.code;
  const paired = await app.api('POST', '/api/devices/pair', { token, body: { code } });
  await app.api('POST', '/api/users', { token, deviceKey: shopPc.key, body: { username: 'asha', displayName: 'Asha', password: 'temp password 9' } });
  await app.api('POST', '/api/auth/login', { body: { username: 'priya', password: 'wrong guess here' } });

  const everything = JSON.stringify([
    await app.db('audit_logs'),
    await app.db('login_attempts'),
    await app.db('sessions'),
    await app.db('devices'),
    await app.db('device_pairing_codes'),
  ]);
  for (const secret of ['very secret one', 'temp password 9', 'wrong guess here', token, paired.body.deviceKey, shopPc.key, code, code.replace('-', '')]) {
    assert.ok(!everything.includes(secret), `a secret was stored in plain text: ${secret.slice(0, 6)}...`);
  }
});

test('answers carry basic security headers and the API is not cached', async (t) => {
  const app = await startApp(t);
  const response = await app.api('GET', '/api/auth/me');

  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-powered-by'), null);
});

test('login tables are protected by the database: attempts cannot be changed, nothing is deleted', async (t) => {
  const app = await startApp(t);
  await app.addUser({ username: 'priya' });
  await app.signIn('priya');
  const attempt = await app.db('login_attempts').first();
  const session = await app.db('sessions').first();

  await assert.rejects(app.db('login_attempts').where({ id: attempt.id }).update({ succeeded: 0, version: 2 }), /cannot be changed/);
  await assert.rejects(app.db('login_attempts').where({ id: attempt.id }).del(), /cannot be deleted/);
  await assert.rejects(app.db('sessions').where({ id: session.id }).del(), /cannot be deleted/);
  await assert.rejects(app.db('sessions').where({ id: session.id }).update({ client_type: 'mobile' }), /raise version by exactly 1/);
  await assert.rejects(app.db('devices').insert({ ...app.base(), name: 'x', key_hash: 'k', revoked_at: '2026-11-27T05:00:00.000Z' }), /CHECK constraint failed/);
});
