const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');

async function signedIn(app, username = 'priya') {
  const user = await app.addUser({ username, displayName: `${username} Sharma` });
  const token = await app.signIn(username, user.password, { client: 'mobile' });
  return { user, token };
}

async function setup(t) {
  const app = await startApp(t);
  const first = await signedIn(app, 'priya');
  const categories = (await app.api('GET', '/api/categories', { token: first.token })).body.categories;
  const ring = categories.find((category) => category.name === 'Ring');
  const call = (method, url, body, token = first.token) => app.api(method, url, { token, body });
  const newItem = (overrides) => call('POST', '/api/items', {
    idempotencyKey: randomUUID(), name: 'Gold ring', categoryId: ring.id, metalCode: 'gold', purity: '22K',
    grossWeightMg: 5200, stoneWeightMg: 200, otherDeductionMg: 0, purchaseCostPaise: 3000000, ...overrides,
  });
  const change = (item, action, extra) => call('POST', `/api/items/${item.id}/${action}`, { idempotencyKey: randomUUID(), expectedVersion: item.version, reason: 'Test', ...extra });
  return { app, first, ring, categories, call, newItem, change };
}

test('starter categories exist, and a new category can be added once', async (t) => {
  const { call, categories } = await setup(t);
  assert.deepEqual(categories.map((c) => c.name), ['Bangle', 'Bracelet', 'Chain', 'Coin', 'Earring', 'Necklace', 'Other', 'Pendant', 'Ring']);

  const added = await call('POST', '/api/categories', { name: 'Anklet' });
  assert.equal(added.status, 201);
  assert.equal((await call('POST', '/api/categories', { name: 'anklet' })).status, 409);
  assert.equal((await call('POST', '/api/categories', { name: '  ' })).status, 400);
  assert.equal((await call('GET', '/api/categories')).body.categories.length, 10);
});

test('adding an item gives it a code, the net weight, a stock movement and an audit row', async (t) => {
  const { app, first, newItem, call } = await setup(t);

  const answer = await newItem();
  assert.equal(answer.status, 201);
  const item = answer.body.item;
  assert.equal(item.code, 'GLD-000001');
  assert.equal(item.barcode, 'GLD-000001');
  assert.equal(item.netWeightMg, 5000, 'gross 5.200 g minus stone 0.200 g');
  assert.equal(item.status, 'available');
  assert.equal(item.createdBy, 'priya Sharma');

  assert.equal((await newItem({ name: 'Second ring' })).body.item.code, 'GLD-000002');
  const silver = await newItem({ metalCode: 'silver', purity: '925', name: 'Silver chain' });
  assert.equal(silver.body.item.code, 'SLV-000001', 'each metal counts on its own');

  const movement = await app.db('stock_movements').where({ item_id: item.id }).first();
  assert.deepEqual([movement.movement_type, movement.weight_change_mg, movement.cost_change_paise], ['add', 5000, 3000000]);
  const audit = await app.db('audit_logs').where({ action: 'item_created', record_id: item.id }).first();
  assert.equal(audit.user_id, first.user.id);

  const detail = await call('GET', `/api/items/${item.id}`);
  assert.equal(detail.body.movements.length, 1);
  assert.equal(detail.body.movements[0].type, 'add');
});

test('adding the same item again (a retry) creates it once; two at the same moment get different codes', async (t) => {
  const { app, newItem, call, ring } = await setup(t);
  const body = { idempotencyKey: randomUUID(), name: 'Gold ring', categoryId: ring.id, metalCode: 'GOLD', purity: '22K', grossWeightMg: 5000, purchaseCostPaise: 100 };

  const original = await call('POST', '/api/items', body);
  const retry = await call('POST', '/api/items', body);
  assert.equal(original.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.replayed, true);
  assert.equal(retry.body.item.id, original.body.item.id);
  assert.equal((await app.db('items').count({ n: '*' }).first()).n, 1);

  const reused = await call('POST', '/api/items', { ...body, name: 'Different' });
  assert.equal(reused.status, 409);
  assert.equal(reused.body.code, 'IDEMPOTENCY_KEY_REUSED');

  const both = await Promise.all([newItem({ name: 'A' }), newItem({ name: 'B' })]);
  assert.deepEqual(both.map((r) => r.status), [201, 201]);
  assert.equal(new Set(both.map((r) => r.body.item.code)).size, 2);
});

test('bad items are refused and nothing is saved', async (t) => {
  const { app, newItem, call } = await setup(t);
  const refused = [
    [{ stoneWeightMg: 5200 }, 400],
    [{ otherDeductionMg: 6000 }, 400],
    [{ grossWeightMg: 12.5 }, 400],
    [{ grossWeightMg: 0 }, 400],
    [{ purchaseCostPaise: -1 }, 400],
    [{ purchaseCostPaise: 10.5 }, 400],
    [{ name: '   ' }, 400],
    [{ purchaseDate: '2026-02-31' }, 400],
    [{ purity: '99K' }, 404],
    [{ categoryId: randomUUID() }, 404],
    [{ supplierId: randomUUID() }, 404],
    [{ idempotencyKey: 'x' }, 400],
  ];
  for (const [change, status] of refused) {
    assert.equal((await newItem(change)).status, status, JSON.stringify(change));
  }
  assert.equal((await call('POST', '/api/items', {}, null)).status, 401);
  assert.equal((await app.db('items').count({ n: '*' }).first()).n, 0);
});

test('items can be listed, searched, filtered and found by code or barcode', async (t) => {
  const { newItem, call } = await setup(t);
  await newItem({ name: 'Plain gold ring' });
  await newItem({ name: 'Gold chain', purity: '18K' });
  await newItem({ name: 'Silver payal', metalCode: 'silver', purity: '925' });

  assert.equal((await call('GET', '/api/items')).body.items.length, 3);
  assert.deepEqual((await call('GET', '/api/items?search=chain')).body.items.map((i) => i.name), ['Gold chain']);
  assert.deepEqual((await call('GET', '/api/items?search=slv')).body.items.map((i) => i.name), ['Silver payal']);
  assert.equal((await call('GET', '/api/items?metalCode=gold')).body.items.length, 2);
  assert.equal((await call('GET', '/api/items?metalCode=gold&purity=18K')).body.items.length, 1);
  assert.equal((await call('GET', '/api/items?search=%25')).body.items.length, 0, 'a percent sign is just text');
  assert.equal((await call('GET', '/api/items?status=sold')).body.items.length, 0);

  assert.equal((await call('GET', '/api/items/by-code/gld-000002')).body.item.name, 'Gold chain');
  assert.equal((await call('GET', '/api/items/by-code/NOPE')).status, 404);
  assert.equal((await call('GET', '/api/items/not-an-id')).status, 400);
});

test('item details can be changed with the current version; an out-of-date version is refused', async (t) => {
  const { app, newItem, call, categories } = await setup(t);
  const item = (await newItem()).body.item;

  const changed = await call('PATCH', `/api/items/${item.id}`, { expectedVersion: 1, name: 'Renamed ring', notes: 'Gift box', categoryId: categories.find((c) => c.name === 'Pendant').id });
  assert.equal(changed.status, 200);
  assert.deepEqual([changed.body.item.name, changed.body.item.category, changed.body.item.version], ['Renamed ring', 'Pendant', 2]);
  const audit = await app.db('audit_logs').where({ action: 'item_updated', record_id: item.id }).first();
  assert.equal(JSON.parse(audit.previous_values).name, 'Gold ring');

  const stale = await call('PATCH', `/api/items/${item.id}`, { expectedVersion: 1, name: 'Late change' });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'ITEM_CHANGED');
  assert.equal(stale.body.current.name, 'Renamed ring');
  assert.equal((await call('PATCH', `/api/items/${item.id}`, { expectedVersion: 2 })).status, 400, 'nothing to change');
});

test('removing, returning and adjusting an item record movements and refuse repeats and stale versions', async (t) => {
  const { app, newItem, change, call } = await setup(t);
  const item = (await newItem()).body.item;

  const stale = await change({ ...item, version: 5 }, 'remove');
  assert.equal(stale.status, 409);

  const adjusted = await change(item, 'adjust', { grossWeightMg: 5700, purchaseCostPaise: 3100000 });
  assert.equal(adjusted.status, 201);
  assert.deepEqual([adjusted.body.item.netWeightMg, adjusted.body.item.purchaseCostPaise, adjusted.body.item.version], [5500, 3100000, 2]);
  const adjustMovement = await app.db('stock_movements').where({ id: adjusted.body.movementId }).first();
  assert.deepEqual([adjustMovement.weight_change_mg, adjustMovement.cost_change_paise], [500, 100000]);
  assert.equal((await change(adjusted.body.item, 'adjust')).status, 400, 'nothing to change');
  assert.equal((await change(adjusted.body.item, 'adjust', { grossWeightMg: 100, stoneWeightMg: 200 })).status, 400, 'net weight must stay above zero');

  const removeBody = { idempotencyKey: randomUUID(), expectedVersion: 2, reason: 'Damaged' };
  const removed = await call('POST', `/api/items/${item.id}/remove`, removeBody);
  assert.equal(removed.status, 201);
  assert.equal(removed.body.item.status, 'removed');
  const removeMovement = await app.db('stock_movements').where({ id: removed.body.movementId }).first();
  assert.deepEqual([removeMovement.weight_change_mg, removeMovement.cost_change_paise], [-5500, -3100000]);

  const retry = await call('POST', `/api/items/${item.id}/remove`, removeBody);
  assert.deepEqual([retry.status, retry.body.replayed], [200, true]);
  assert.equal((await app.db('stock_movements').where({ item_id: item.id }).count({ n: '*' }).first()).n, 3);

  assert.equal((await change(removed.body.item, 'remove')).status, 409, 'already removed');
  assert.equal((await change(removed.body.item, 'return')).status, 409, 'only a sold item can be returned');

  await app.db('items').where({ id: item.id }).update({ status: 'sold', version: 4 });
  const returned = await change({ ...item, version: 4 }, 'return');
  assert.equal(returned.status, 201);
  assert.equal(returned.body.item.status, 'available');
  const returnMovement = await app.db('stock_movements').where({ id: returned.body.movementId }).first();
  assert.deepEqual([returnMovement.weight_change_mg, returnMovement.cost_change_paise], [5500, 3100000]);
});

test('two people changing the same item at the same moment: only one succeeds', async (t) => {
  const { app, newItem, change } = await setup(t);
  const second = await signedIn(app, 'ravi');
  const item = (await newItem()).body.item;
  const results = await Promise.all([
    change(item, 'remove'),
    app.api('POST', `/api/items/${item.id}/adjust`, { token: second.token, body: { idempotencyKey: randomUUID(), expectedVersion: 1, reason: 'Re-weighed', grossWeightMg: 6000 } }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await app.db('stock_movements').where({ item_id: item.id, movement_type: 'add' }).count({ n: '*' }).first()).n, 1);
});

test('a stock change can be reversed once; the history keeps both rows', async (t) => {
  const { app, newItem, change, call } = await setup(t);
  const item = (await newItem()).body.item;
  const removed = await change(item, 'remove');

  const reverse = (movementId, version, extra) => call('POST', `/api/stock/movements/${movementId}/reverse`, { idempotencyKey: randomUUID(), expectedVersion: version, reason: 'Mistake', ...extra });
  const reversed = await reverse(removed.body.movementId, removed.body.item.version);
  assert.equal(reversed.status, 201);
  assert.equal((await call('GET', `/api/items/${item.id}`)).body.item.status, 'available');

  const history = (await call('GET', `/api/items/${item.id}`)).body.movements;
  assert.deepEqual(history.map((m) => m.type), ['reversal', 'remove', 'add']);
  assert.equal(history[1].reversedByMovementId, reversed.body.reversalId);
  assert.equal(history[0].weightChangeMg, 5000, 'the reversal is the opposite of the removal');

  const again = await reverse(removed.body.movementId, 3);
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'ALREADY_REVERSED');
  assert.equal((await reverse(reversed.body.reversalId, 3)).status, 400, 'a reversal cannot be reversed');

  // Reversing the adding makes the item "removed"; a weight correction cannot be reversed.
  const addMovement = history[2];
  const addReversed = await reverse(addMovement.id, 3);
  assert.equal(addReversed.status, 201);
  assert.equal((await call('GET', `/api/items/${item.id}`)).body.item.status, 'removed');

  const other = (await newItem({ name: 'Other' })).body.item;
  const adjusted = await change(other, 'adjust', { grossWeightMg: 9000 });
  assert.equal((await reverse(adjusted.body.movementId, 2)).status, 400);
  assert.equal((await reverse(randomUUID(), 1)).status, 404);

  // A change made by an invoice can only be undone by cancelling the invoice.
  const sale = (await newItem({ name: 'Sold ring' })).body.item;
  const sold = { ...app.base(), item_id: sale.id, movement_type: 'sell', weight_change_mg: -5000, cost_change_paise: -3000000, reference_type: 'invoice', reference_id: randomUUID() };
  await app.db('stock_movements').insert(sold);
  const blocked = await reverse(sold.id, 1);
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /Cancel the invoice/);
});

test('weighed pools: cost follows the average, rounding half up, and everything leaves when emptied', async (t) => {
  const { call } = await setup(t);
  const created = await call('POST', '/api/stock/pools', { name: 'Gold 22K bulk', metalCode: 'gold', purity: '22K' });
  assert.equal(created.status, 201);
  const poolId = created.body.pool.id;
  assert.equal((await call('POST', '/api/stock/pools', { name: 'Gold 22K bulk', metalCode: 'gold', purity: '22K' })).status, 409);

  const move = (version, body) => call('POST', `/api/stock/pools/${poolId}/movements`, { idempotencyKey: randomUUID(), expectedVersion: version, reason: 'Test', ...body });
  const added = await move(1, { type: 'add', weightMg: 10000, costPaise: 7000000 });
  assert.equal(added.status, 201);

  const removed = await move(2, { type: 'remove', weightMg: 3000 });
  assert.equal(removed.status, 201);
  let pool = (await call('GET', `/api/stock/pools/${poolId}`)).body.pool;
  assert.deepEqual([pool.weightMg, pool.costPaise, pool.averageCostPerGramPaise], [7000, 4900000, 700000]);

  // A tiny pool shows the rounding rule: 5 paise over 2 mg, removing 1 mg takes 2.5 -> 3 paise.
  const tiny = (await call('POST', '/api/stock/pools', { name: 'Tiny', metalCode: 'silver', purity: '925' })).body.pool;
  const tinyMove = (version, body) => call('POST', `/api/stock/pools/${tiny.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: version, reason: 'Test', ...body });
  await tinyMove(1, { type: 'add', weightMg: 2, costPaise: 5 });
  await tinyMove(2, { type: 'remove', weightMg: 1 });
  let tinyPool = (await call('GET', `/api/stock/pools/${tiny.id}`)).body;
  assert.deepEqual([tinyPool.pool.weightMg, tinyPool.pool.costPaise], [1, 2]);
  assert.equal(tinyPool.movements[0].costChangePaise, -3);
  await tinyMove(3, { type: 'remove', weightMg: 1 });
  tinyPool = (await call('GET', `/api/stock/pools/${tiny.id}`)).body;
  assert.deepEqual([tinyPool.pool.weightMg, tinyPool.pool.costPaise], [0, 0], 'no cost is left behind');

  assert.equal((await move(3, { type: 'remove', weightMg: 8000 })).status, 400);
  assert.equal((await move(1, { type: 'remove', weightMg: 1 })).status, 409, 'stale version');
  assert.equal((await move(3, { type: 'remove', weightMg: 0 })).status, 400);
  pool = (await call('GET', `/api/stock/pools/${poolId}`)).body.pool;
  assert.equal(pool.weightMg, 7000);
});

test('a pool change can be reversed, and the old adjustment route still works', async (t) => {
  const { call } = await setup(t);
  const pool = (await call('POST', '/api/stock/pools', { name: 'Silver bulk', metalCode: 'silver', purity: '999' })).body.pool;
  const added = await call('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: 1, type: 'add', weightMg: 5000, costPaise: 40000, reason: 'Bought' });
  const reversed = await call('POST', `/api/stock/movements/${added.body.movementId}/reverse`, { idempotencyKey: randomUUID(), expectedVersion: 2, reason: 'Entered by mistake' });
  assert.equal(reversed.status, 201);
  const after = (await call('GET', `/api/stock/pools/${pool.id}`)).body.pool;
  assert.deepEqual([after.weightMg, after.costPaise, after.version], [0, 0, 3]);

  const adjust = await call('POST', `/api/stock/pools/${pool.id}/adjustments`, { idempotencyKey: randomUUID(), expectedVersion: 3, weightChangeMg: 1000, reason: 'Counted' });
  assert.equal(adjust.status, 201);
  // Undoing the adding of the 1,000 mg correction takes it out again.
  const second = await call('POST', `/api/stock/movements/${adjust.body.movementId}/reverse`, { idempotencyKey: randomUUID(), expectedVersion: 4, reason: 'Undo' });
  assert.equal(second.status, 201);
  const history = await call('GET', `/api/stock/movements?poolId=${pool.id}`);
  assert.equal(history.body.movements.length, 4);
});

test('the stock summary totals pieces and pools by metal and purity', async (t) => {
  const { newItem, call, change } = await setup(t);
  await newItem();
  await newItem({ grossWeightMg: 3000, stoneWeightMg: 0, purchaseCostPaise: 1000000 });
  const removed = (await newItem({ name: 'Gone' })).body.item;
  await change(removed, 'remove');
  const pool = (await call('POST', '/api/stock/pools', { name: 'Gold 22K bulk', metalCode: 'gold', purity: '22K' })).body.pool;
  await call('POST', `/api/stock/pools/${pool.id}/movements`, { idempotencyKey: randomUUID(), expectedVersion: 1, type: 'add', weightMg: 2000, costPaise: 900000, reason: 'Bought' });

  const summary = (await call('GET', '/api/stock/summary')).body;
  assert.deepEqual(summary.items, [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K', pieces: 2, netWeightMg: 8000, costPaise: 4000000 }]);
  assert.deepEqual(summary.pools, [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K', weightMg: 2000, costPaise: 900000 }]);
});

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('an item photo can be saved, shown and replaced; bad pictures are refused', async (t) => {
  const { app, newItem, call, first } = await setup(t);
  const item = (await newItem()).body.item;
  assert.equal(item.hasPhoto, false);
  assert.equal((await call('GET', `/api/items/${item.id}/photo`)).status, 404);

  const saved = await call('POST', `/api/items/${item.id}/photo`, { expectedVersion: 1, contentType: 'image/png', dataBase64: PNG });
  assert.equal(saved.status, 201);
  assert.deepEqual([saved.body.item.hasPhoto, saved.body.item.version], [true, 2]);
  assert.ok(fs.existsSync(path.join(app.folder, 'photos', `${item.id}.png`)));

  const response = await fetch(`${app.baseUrl}/api/items/${item.id}/photo`, { headers: { authorization: `Bearer ${first.token}` } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await response.arrayBuffer()).toString('base64'), PNG);
  assert.equal((await fetch(`${app.baseUrl}/api/items/${item.id}/photo`)).status, 401);

  assert.equal((await call('POST', `/api/items/${item.id}/photo`, { expectedVersion: 1, contentType: 'image/png', dataBase64: PNG })).status, 409);
  assert.equal((await call('POST', `/api/items/${item.id}/photo`, { expectedVersion: 2, contentType: 'image/png', dataBase64: Buffer.from('not a picture').toString('base64') })).status, 400);
  assert.equal((await call('POST', `/api/items/${item.id}/photo`, { expectedVersion: 2, contentType: 'image/gif', dataBase64: PNG })).status, 400);

  const huge = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(4.2 * 1024 * 1024)]).toString('base64');
  assert.equal((await call('POST', `/api/items/${item.id}/photo`, { expectedVersion: 2, contentType: 'image/png', dataBase64: huge })).status, 413);
  assert.equal((await call('POST', `/api/items/${item.id}/photo`, { expectedVersion: 2, contentType: 'image/png', dataBase64: PNG }, null)).status, 401);

  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
  const replaced = await call('POST', `/api/items/${item.id}/photo`, { expectedVersion: 2, contentType: 'image/jpeg', dataBase64: jpeg });
  assert.equal(replaced.status, 201);
  assert.ok(!fs.existsSync(path.join(app.folder, 'photos', `${item.id}.png`)), 'the old picture is replaced');
  assert.equal((await fetch(`${app.baseUrl}/api/items/${item.id}/photo`, { headers: { authorization: `Bearer ${first.token}` } })).headers.get('content-type'), 'image/jpeg');
});
