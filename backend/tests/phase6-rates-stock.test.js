const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');
const { addRate } = require('../src/services/rates');
const { createStockService } = require('../src/services/stock');
const { parseRupeesToPaise, formatPaise } = require('../src/utils/money');

test('rupee text is turned into whole paise without decimal errors', () => {
  assert.equal(parseRupeesToPaise('7250.50'), 725050);
  assert.equal(parseRupeesToPaise('7250.5'), 725050);
  assert.equal(parseRupeesToPaise('7250'), 725000);
  assert.equal(parseRupeesToPaise('0.07'), 7);
  assert.equal(parseRupeesToPaise('19.99'), 1999, 'a value that is inexact as a float');
  for (const bad of ['', 'abc', '-5', '1.234', '1,000', '1e3', '.5', '1.']) {
    assert.equal(parseRupeesToPaise(bad), null, `"${bad}" is refused`);
  }
  assert.equal(formatPaise(725050), '7250.50');
  assert.equal(formatPaise(7), '0.07');
});

async function signedInPhone(app, username = 'priya') {
  const user = await app.addUser({ username });
  const token = await app.signIn(username, user.password, { client: 'mobile' });
  return { user, token };
}

test('the phone gets the newest rate for every purity, with its date', async (t) => {
  const app = await startApp(t);
  const { user, token } = await signedInPhone(app);
  const actor = await app.db('users').where({ id: user.id }).first();

  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 700000, effectiveDate: '2026-11-26' });
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 730000, effectiveDate: '2026-11-27' });
  // An older date entered later must not hide the newer date.
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 650000, effectiveDate: '2026-11-20' });
  await addRate(app.db, actor, { metalCode: 'silver', purity: '925', ratePerGramPaise: 9000, effectiveDate: '2026-11-27' });

  const answer = await app.api('GET', '/api/rates/latest', { token });
  assert.equal(answer.status, 200);
  assert.deepEqual(
    answer.body.rates.map((rate) => [rate.metalCode, rate.purity, rate.ratePerGramPaise, rate.effectiveDate]),
    [['GOLD', '22K', 730000, '2026-11-27'], ['SILVER', '925', 9000, '2026-11-27']],
    'gold and silver are separate, and purities without a rate are not listed',
  );
  assert.ok(answer.body.fetchedAt);

  const audit = await app.db('audit_logs').where({ action: 'rate_added' });
  assert.equal(audit.length, 5);
  assert.equal(await app.db('metal_rates').count({ n: '*' }).first().then((row) => row.n), 5, 'old rates are kept');
});

test('rates need a sign-in, and a bad rate is refused', async (t) => {
  const app = await startApp(t);
  assert.equal((await app.api('GET', '/api/rates/latest')).status, 401);

  const actor = await app.addUser({ username: 'priya' });
  await assert.rejects(addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 0, effectiveDate: '2026-11-27' }), /positive/);
  await assert.rejects(addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 100.5, effectiveDate: '2026-11-27' }), /whole paise/);
  await assert.rejects(addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 100, effectiveDate: '27-11-2026' }), /date/);
  await assert.rejects(addRate(app.db, actor, { metalCode: 'gold', purity: '99K', ratePerGramPaise: 100, effectiveDate: '2026-11-27' }), /no gold purity called "99K"/);
});

// A pool with 10.000 g of metal, and a phone signed in for each of two people.
async function poolWithTwoPeople(t) {
  const app = await startApp(t);
  const first = await signedInPhone(app, 'priya');
  const second = await signedInPhone(app, 'ravi');
  const priya = await app.db('users').where({ id: first.user.id }).first();
  const stock = createStockService(app.db);
  const { id: poolId } = await stock.createPool(priya, { name: 'Gold 22K bulk', metalCode: 'gold', purity: '22K' });
  const adjust = (token, body) => app.api('POST', `/api/stock/pools/${poolId}/adjustments`, { token, body });
  const request = (overrides) => ({ idempotencyKey: randomUUID(), expectedVersion: 1, weightChangeMg: 10000, reason: 'Opening stock', ...overrides });
  const pool = () => app.db('stock_pools').where({ id: poolId }).first();
  return { app, first, second, poolId, adjust, request, pool };
}

test('a stock change updates the pool, the movement history and the audit history together', async (t) => {
  const { app, first, adjust, request, pool, poolId } = await poolWithTwoPeople(t);

  const answer = await adjust(first.token, request());
  assert.equal(answer.status, 201);
  assert.equal(answer.body.replayed, false);
  assert.deepEqual(answer.body.pool, { id: poolId, name: 'Gold 22K bulk', weightMg: 10000, version: 2 });

  assert.equal((await pool()).current_weight_mg, 10000);
  const movement = await app.db('stock_movements').where({ stock_pool_id: poolId }).first();
  assert.equal(movement.movement_type, 'adjust');
  assert.equal(movement.weight_change_mg, 10000);
  assert.equal(movement.created_by, first.user.id);
  const audit = await app.db('audit_logs').where({ action: 'stock_adjusted' }).first();
  assert.equal(audit.record_id, movement.id);
  assert.deepEqual(JSON.parse(audit.previous_values), { poolId, weightMg: 0, version: 1 });
  assert.equal(JSON.parse(audit.new_values).weightMg, 10000);

  const list = await app.api('GET', '/api/stock/pools', { token: first.token });
  assert.deepEqual(list.body.pools.map((row) => [row.weightMg, row.version]), [[10000, 2]]);
});

test('sending the same request again (a retry) changes nothing a second time', async (t) => {
  const { app, first, adjust, request, pool } = await poolWithTwoPeople(t);
  const body = request();

  const original = await adjust(first.token, body);
  assert.equal(original.status, 201);
  const retry = await adjust(first.token, body);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.replayed, true);
  assert.equal(retry.body.movementId, original.body.movementId);

  assert.equal((await pool()).current_weight_mg, 10000, 'added once, not twice');
  assert.equal((await app.db('stock_movements').count({ n: '*' }).first()).n, 1);

  // A retry still works after someone else has changed the stock in between.
  await adjust(first.token, request({ expectedVersion: 2, weightChangeMg: 500 }));
  const lateRetry = await adjust(first.token, body);
  assert.equal(lateRetry.body.replayed, true);
  assert.equal((await pool()).current_weight_mg, 10500);

  // The same code cannot be reused for a different change.
  const reused = await adjust(first.token, { ...body, weightChangeMg: 99999 });
  assert.equal(reused.status, 409);
  assert.equal(reused.body.code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal((await pool()).current_weight_mg, 10500);
});

test('a change based on out-of-date stock is refused and nothing is overwritten', async (t) => {
  const { first, second, adjust, request, pool } = await poolWithTwoPeople(t);

  assert.equal((await adjust(first.token, request())).status, 201);
  // Ravi was still looking at version 1.
  const stale = await adjust(second.token, request({ weightChangeMg: -2000 }));
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'STOCK_CHANGED');
  assert.equal(stale.body.current.weightMg, 10000);
  assert.equal(stale.body.current.version, 2);
  assert.equal((await pool()).current_weight_mg, 10000);

  // After looking again he can go ahead.
  const fresh = await adjust(second.token, request({ expectedVersion: 2, weightChangeMg: -2000 }));
  assert.equal(fresh.status, 201);
  assert.equal((await pool()).current_weight_mg, 8000);
});

test('two people changing the same stock at the same moment: only one succeeds', async (t) => {
  const { app, first, second, adjust, request, pool } = await poolWithTwoPeople(t);

  const results = await Promise.all([
    adjust(first.token, request({ weightChangeMg: 3000 })),
    adjust(second.token, request({ weightChangeMg: 4000 })),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  const winner = results.find((result) => result.status === 201);
  assert.equal((await pool()).current_weight_mg, winner.body.pool.weightMg);
  assert.equal((await app.db('stock_movements').count({ n: '*' }).first()).n, 1);
});

test('the same request arriving twice at the same moment is applied once', async (t) => {
  const { app, first, adjust, request, pool } = await poolWithTwoPeople(t);
  const body = request();

  const results = await Promise.all([adjust(first.token, body), adjust(first.token, body)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 201]);
  assert.equal((await pool()).current_weight_mg, 10000);
  assert.equal((await app.db('stock_movements').count({ n: '*' }).first()).n, 1);
});

test('stock cannot go below zero, and bad requests are refused', async (t) => {
  const { app, first, adjust, request, pool, poolId } = await poolWithTwoPeople(t);

  const tooMuch = await adjust(first.token, request({ weightChangeMg: -1 }));
  assert.equal(tooMuch.status, 400);
  assert.equal(tooMuch.body.code, 'NOT_ENOUGH_STOCK');

  for (const bad of [
    { weightChangeMg: 12.5 },
    { weightChangeMg: 0 },
    { weightChangeMg: '100' },
    { idempotencyKey: 'not-a-uuid' },
    { expectedVersion: 0 },
    { reason: '   ' },
  ]) {
    const answer = await adjust(first.token, request(bad));
    assert.equal(answer.status, 400, JSON.stringify(bad));
  }
  assert.equal((await adjust(first.token, request())).status, 201);
  assert.equal((await pool()).current_weight_mg, 10000);

  const missing = await app.api('POST', `/api/stock/pools/${randomUUID()}/adjustments`, { token: first.token, body: request() });
  assert.equal(missing.status, 404);
  const noLogin = await app.api('POST', `/api/stock/pools/${poolId}/adjustments`, { body: request() });
  assert.equal(noLogin.status, 401);
  assert.equal((await app.db('stock_movements').count({ n: '*' }).first()).n, 1, 'only the one good change was saved');
});
