const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');

async function signedIn(app, username = 'priya', client = 'mobile') {
  const user = await app.addUser({ username, displayName: `${username} Sharma` });
  const token = await app.signIn(username, user.password, { client });
  return { user, token };
}

const rateBody = (overrides) => ({
  idempotencyKey: randomUUID(),
  metalCode: 'gold',
  purity: '22K',
  ratePerGramPaise: 725050,
  effectiveDate: '2026-11-27',
  ...overrides,
});

const count = async (app) => (await app.db('metal_rates').count({ n: '*' }).first()).n;

test('a signed-in person enters a rate; it is saved with the name, a history row and an audit row', async (t) => {
  const app = await startApp(t);
  const { user, token } = await signedIn(app);

  const first = await app.api('POST', '/api/rates', { token, body: rateBody({ ratePerGramPaise: 700000, effectiveDate: '2026-11-26' }) });
  assert.equal(first.status, 201);
  const second = await app.api('POST', '/api/rates', { token, body: rateBody({ notes: 'Morning rate' }) });
  assert.equal(second.status, 201);
  assert.equal(second.body.replayed, false);
  assert.deepEqual(
    { ...second.body.rate, id: undefined, enteredAt: undefined },
    {
      id: undefined, metalCode: 'GOLD', metalName: 'Gold', purity: '22K', ratePerGramPaise: 725050,
      effectiveDate: '2026-11-27', enteredAt: undefined, enteredBy: 'priya Sharma', notes: 'Morning rate',
    },
  );

  const audit = await app.db('audit_logs').where({ action: 'rate_added', record_id: second.body.rate.id }).first();
  assert.equal(audit.user_id, user.id);
  assert.deepEqual(JSON.parse(audit.previous_values), { ratePerGramPaise: 700000, effectiveDate: '2026-11-26' });
  assert.equal(JSON.parse(audit.new_values).ratePerGramPaise, 725050);

  const latest = await app.api('GET', '/api/rates/latest', { token });
  assert.deepEqual(latest.body.rates.map((rate) => [rate.purity, rate.ratePerGramPaise, rate.enteredBy]), [['22K', 725050, 'priya Sharma']]);
});

test('a rate entered with no date is dated today, and a day can have several rates (the newest wins)', async (t) => {
  const app = await startApp(t);
  const { token } = await signedIn(app, 'priya', undefined);

  const noDate = await app.api('POST', '/api/rates', { token, body: rateBody({ effectiveDate: undefined }) });
  assert.equal(noDate.status, 201);
  assert.equal(noDate.body.rate.effectiveDate, '2026-11-27');

  assert.equal((await app.api('POST', '/api/rates', { token, body: rateBody({ ratePerGramPaise: 731000 }) })).status, 201);
  const latest = await app.api('GET', '/api/rates/latest', { token });
  assert.equal(latest.body.rates[0].ratePerGramPaise, 731000);
  assert.equal(await count(app), 2, 'the earlier rate of the same day is kept');
});

test('history shows every rate, newest first, and can be filtered by metal and purity', async (t) => {
  const app = await startApp(t);
  const { token } = await signedIn(app);
  for (const body of [
    rateBody({ ratePerGramPaise: 700000, effectiveDate: '2026-11-25' }),
    rateBody({ ratePerGramPaise: 725050, effectiveDate: '2026-11-27' }),
    rateBody({ ratePerGramPaise: 710000, effectiveDate: '2026-11-26' }),
    rateBody({ ratePerGramPaise: 650000, effectiveDate: '2026-11-27', purity: '18K' }),
    rateBody({ ratePerGramPaise: 9000, effectiveDate: '2026-11-27', metalCode: 'silver', purity: '925' }),
  ]) {
    assert.equal((await app.api('POST', '/api/rates', { token, body })).status, 201);
  }

  const all = await app.api('GET', '/api/rates/history', { token });
  assert.equal(all.body.rates.length, 5);

  const gold22 = await app.api('GET', '/api/rates/history?metalCode=gold&purity=22K', { token });
  assert.deepEqual(gold22.body.rates.map((rate) => [rate.effectiveDate, rate.ratePerGramPaise]), [
    ['2026-11-27', 725050], ['2026-11-26', 710000], ['2026-11-25', 700000],
  ]);
  const silver = await app.api('GET', '/api/rates/history?metalCode=silver', { token });
  assert.deepEqual(silver.body.rates.map((rate) => rate.purity), ['925']);

  const limited = await app.api('GET', '/api/rates/history?limit=2', { token });
  assert.equal(limited.body.rates.length, 2);
  assert.equal((await app.api('GET', '/api/rates/history?limit=0', { token })).status, 400);

  // An older date entered later does not replace the newer rate as the "latest".
  const latest = await app.api('GET', '/api/rates/latest', { token });
  const gold = latest.body.rates.find((rate) => rate.purity === '22K');
  assert.equal(gold.ratePerGramPaise, 725050);
});

test('the list of purities offers gold and silver separately', async (t) => {
  const app = await startApp(t);
  const { token } = await signedIn(app);
  const answer = await app.api('GET', '/api/rates/purities', { token });
  assert.equal(answer.status, 200);
  assert.deepEqual(
    answer.body.purities.map((item) => `${item.metalCode} ${item.purity}`),
    ['GOLD 24K', 'GOLD 22K', 'GOLD 18K', 'GOLD 14K', 'SILVER 999', 'SILVER 925', 'SILVER 800'],
  );
});

test('sending the same rate again (a retry or double click) saves it only once', async (t) => {
  const app = await startApp(t);
  const { token } = await signedIn(app);
  const body = rateBody();

  const original = await app.api('POST', '/api/rates', { token, body });
  assert.equal(original.status, 201);
  const retry = await app.api('POST', '/api/rates', { token, body });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.replayed, true);
  assert.equal(retry.body.rate.id, original.body.rate.id);
  assert.equal(await count(app), 1);
  assert.equal((await app.db('audit_logs').where({ action: 'rate_added' })).length, 1);

  // The same code cannot be reused for a different rate.
  const reused = await app.api('POST', '/api/rates', { token, body: { ...body, ratePerGramPaise: 999999 } });
  assert.equal(reused.status, 409);
  assert.equal(reused.body.code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(await count(app), 1);

  // Two copies arriving at the same moment are also saved once.
  const body2 = rateBody({ ratePerGramPaise: 726000 });
  const both = await Promise.all([app.api('POST', '/api/rates', { token, body: body2 }), app.api('POST', '/api/rates', { token, body: body2 })]);
  assert.deepEqual(both.map((result) => result.status).sort(), [200, 201]);
  assert.equal(await count(app), 2);
});

test('bad rates are refused and nothing is saved', async (t) => {
  const app = await startApp(t);
  const { token } = await signedIn(app);

  const refused = [
    [{ ratePerGramPaise: 0 }, 400],
    [{ ratePerGramPaise: -5 }, 400],
    [{ ratePerGramPaise: 100.5 }, 400],
    [{ ratePerGramPaise: '7250' }, 400],
    [{ ratePerGramPaise: 2_000_000_000 }, 400],
    [{ idempotencyKey: 'not-a-uuid' }, 400],
    [{ effectiveDate: '28-11-2026' }, 400],
    [{ effectiveDate: '2026-02-31' }, 400],
    [{ effectiveDate: '2026-11-28' }, 400],
    [{ notes: 'x'.repeat(201) }, 400],
    [{ purity: '99K' }, 404],
    [{ metalCode: 'platinum' }, 404],
    [{ metalCode: 'silver', purity: '22K' }, 404],
  ];
  for (const [change, status] of refused) {
    const answer = await app.api('POST', '/api/rates', { token, body: rateBody(change) });
    assert.equal(answer.status, status, JSON.stringify(change));
  }
  assert.equal(await count(app), 0);

  const noLogin = await app.api('POST', '/api/rates', { body: rateBody() });
  assert.equal(noLogin.status, 401);
  assert.equal((await app.api('GET', '/api/rates/history')).status, 401);
  assert.equal((await app.api('GET', '/api/rates/purities')).status, 401);
  assert.equal(await count(app), 0);
});

test('a saved rate can never be changed or deleted', async (t) => {
  const app = await startApp(t);
  const { token } = await signedIn(app);
  const saved = await app.api('POST', '/api/rates', { token, body: rateBody() });

  await assert.rejects(app.db('metal_rates').where({ id: saved.body.rate.id }).update({ rate_per_gram_paise: 1 }));
  await assert.rejects(app.db('metal_rates').where({ id: saved.body.rate.id }).del());
  assert.equal((await app.db('metal_rates').where({ id: saved.body.rate.id }).first()).rate_per_gram_paise, 725050);
});
