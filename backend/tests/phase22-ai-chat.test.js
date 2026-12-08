const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApp } = require('./helpers/app');
const { addRate } = require('../src/services/rates');
const { createOllamaClient } = require('../src/services/chat/ollama');

// A stand-in for the AI model. "script" is a list of steps, one per call from the assistant. A
// step is a message object, or a function that gets the messages sent so far and returns one.
// Every call is saved in "calls" so tests can check exactly what the model was shown.
function fakeModel(script) {
  const calls = [];
  const steps = [...script];
  return {
    calls,
    async status() { return { running: true, modelReady: true, model: 'fake' }; },
    async chat({ messages, tools }) {
      calls.push({ messages: JSON.parse(JSON.stringify(messages)), toolNames: tools.map((tool) => tool.function.name) });
      const step = steps.shift();
      if (!step) throw new Error('The fake model ran out of steps.');
      return typeof step === 'function' ? step(messages) : step;
    },
  };
}

const callTool = (name, args) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] });
const say = (content) => ({ role: 'assistant', content });
const lastToolResult = (messages) => JSON.parse(messages.filter((message) => message.role === 'tool').at(-1).content);

async function setup(t, script) {
  const llm = fakeModel(script);
  const app = await startApp(t, { ai: { llm } });
  const user = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const token = await app.signIn('priya', user.password);
  const device = await app.addDevice();
  const actor = await app.db('users').where({ id: user.id }).first();
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  const ask = (message, { computer = true, history, tokenOverride } = {}) => app.api('POST', '/api/chat/message', {
    token: tokenOverride || token, deviceKey: computer ? device.key : undefined, body: { message, history },
  });
  const call = (method, url, body, { computer = true, tokenOverride } = {}) => app.api(method, url, { token: tokenOverride || token, deviceKey: computer ? device.key : undefined, body });
  return { app, llm, ask, call, actor, token, device };
}

test('asking for the gold rate runs the rate tool and answers from its result', async (t) => {
  const { ask, llm } = await setup(t, [
    callTool('get_rates', { metal: 'gold' }),
    (messages) => say(`22K gold is ${lastToolResult(messages).rates[0].ratePerGram} per gram.`),
  ]);
  const { status, body } = await ask('What is the gold rate today?');
  assert.equal(status, 200);
  assert.equal(body.reply, '22K gold is Rs. 7,250.50 per gram.');
  assert.deepEqual(body.toolsUsed, ['get_rates']);
  assert.equal(body.proposal, null);
  // The model was told today's date and given the question.
  assert.match(llm.calls[0].messages[0].content, /Today is 2026-11-27/);
  assert.equal(llm.calls[0].messages.at(-1).content, 'What is the gold rate today?');
});

test('earlier messages are passed on, so follow-up questions work', async (t) => {
  const { ask, llm } = await setup(t, [say('ok')]);
  await ask('And silver?', { history: [{ role: 'user', text: 'Gold rate?' }, { role: 'assistant', text: 'Rs. 7,250.50' }] });
  assert.deepEqual(llm.calls[0].messages.slice(1).map((message) => message.content), ['Gold rate?', 'Rs. 7,250.50', 'And silver?']);
});

test('sales, stock, orders and owed money are read from the real records', async (t) => {
  const { app, ask, llm } = await setup(t, [
    callTool('get_sales_summary', { period: 'today' }),
    callTool('get_stock_summary', {}),
    callTool('get_outstanding', {}),
    callTool('get_orders_summary', {}),
    say('done'),
  ]);
  const customer = await app.addCustomer({ name: 'Asha Verma', mobile: '9876543210' });
  await app.addItem({ name: 'Plain ring', net_weight_mg: 5000 });
  await app.addInvoice(customer.id, { invoice_date: '2026-11-27', items_total_paise: 1000000, discount_paise: 0, total_paise: 1000000 });
  await app.addOrder(customer.id, { status: 'new', expected_delivery_date: '2026-11-20' });

  const { body } = await ask('Give me everything');
  assert.deepEqual(body.toolsUsed, ['get_sales_summary', 'get_stock_summary', 'get_outstanding', 'get_orders_summary']);
  const results = llm.calls.at(-1).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content));
  assert.equal(results[0].invoicesIssued, 1);
  assert.equal(results[0].salesWithoutTax, 'Rs. 10,000.00');
  assert.deepEqual(results[1].stock, [{ metal: 'Gold', purity: '22K', pieces: 1, totalNetWeight: '5.000 g' }]);
  assert.equal(results[2].totalOwed, 'Rs. 10,000.00');
  assert.equal(results[2].customersOwing, 1);
  assert.equal(results[3].overdue, 1);
});

test('customer names and phone numbers never reach the AI', async (t) => {
  const { app, ask, llm } = await setup(t, [callTool('get_outstanding', {}), callTool('get_orders_summary', {}), callTool('get_sales_summary', {}), say('ok')]);
  const customer = await app.addCustomer({ name: 'Asha Verma', mobile: '9876543210' });
  await app.addInvoice(customer.id, { invoice_date: '2026-11-27', items_total_paise: 500000, discount_paise: 0, total_paise: 500000 });
  await ask('Who owes money?');
  const everythingSent = JSON.stringify(llm.calls);
  assert.doesNotMatch(everythingSent, /Asha|Verma|9876543210/);
});

test('item lookups report availability by code or name', async (t) => {
  const { app, ask, llm } = await setup(t, [callTool('find_items', { search: 'chain' }), say('ok')]);
  await app.addItem({ name: 'Gold chain', item_code: 'GLD-000777', status: 'sold' });
  await ask('Is the gold chain still available?');
  const result = lastToolResult(llm.calls.at(-1).messages);
  assert.deepEqual(result.items.map((item) => [item.code, item.status]), [['GLD-000777', 'sold']]);
});

test('a phone gets questions only: no profit and no tools that prepare changes', async (t) => {
  const { ask, llm, call } = await setup(t, [callTool('get_profit', { period: 'this_month' }), callTool('propose_set_rate', { metal: 'GOLD', purity: '22K', ratePerGramRupees: 8000 }), say('Only on the shop computer.')]);
  const { status, body } = await ask('Set gold to 8000', { computer: false });
  assert.equal(status, 200);
  assert.equal(body.proposal, null);
  assert.equal(body.draft, null);
  const phoneTools = llm.calls[0].toolNames;
  assert.ok(phoneTools.includes('get_rates'));
  for (const hidden of ['get_profit', 'propose_set_rate', 'prepare_invoice_draft', 'prepare_order_draft']) assert.ok(!phoneTools.includes(hidden), hidden);
  // Even if the model asks for them anyway, they are refused and nothing changes.
  const results = llm.calls.at(-1).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content));
  assert.ok(results.every((result) => /not available/.test(result.error)));
  const rates = (await call('GET', '/api/rates/history')).body.rates;
  assert.equal(rates.length, 1);
});

test('profit is available on the shop computer and matches the report', async (t) => {
  const { ask, llm } = await setup(t, [callTool('get_profit', { period: 'this_month' }), say('ok')]);
  await ask('Profit this month?');
  const result = lastToolResult(llm.calls.at(-1).messages);
  assert.equal(result.period, 'this month so far');
  assert.equal(result.netProfit, 'Rs. 0.00');
});

test('setting a rate saves nothing until Confirm, then saves once with an audit record', async (t) => {
  const { ask, call, app } = await setup(t, [callTool('propose_set_rate', { metal: 'gold', purity: '22k', ratePerGramRupees: 7300.5 }), say('Please check the card and press Confirm.')]);
  const asked = await ask('Set 22K gold to 7300.50');
  assert.equal(asked.status, 200);
  assert.equal(asked.body.proposal.summary, 'Set Gold 22K to Rs. 7,300.50 per gram, dated 2026-11-27');
  assert.equal((await call('GET', '/api/rates/history')).body.rates.length, 1);

  const confirmed = await call('POST', '/api/chat/confirm', { proposalId: asked.body.proposal.id });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.replayed, false);
  assert.equal(confirmed.body.rate.ratePerGramPaise, 730050);
  const rates = (await call('GET', '/api/rates/history')).body.rates;
  assert.equal(rates.length, 2);
  assert.equal(rates[0].notes, 'Entered through the AI assistant');
  assert.equal(await app.db('audit_logs').where({ action: 'rate_added' }).count({ n: '*' }).first().then((row) => row.n), 2);

  // Pressing Confirm twice (a double click or a retry) adds nothing more.
  const again = await call('POST', '/api/chat/confirm', { proposalId: asked.body.proposal.id });
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true);
  assert.equal((await call('GET', '/api/rates/history')).body.rates.length, 2);
});

test('Confirm needs an approved computer, the same person and an unexpired suggestion', async (t) => {
  const { app, ask, call } = await setup(t, [callTool('propose_set_rate', { metal: 'gold', purity: '22K', ratePerGramRupees: 7400 }), say('ok')]);
  const { body } = await ask('Set 22K to 7400');
  const proposalId = body.proposal.id;

  assert.equal((await call('POST', '/api/chat/confirm', { proposalId }, { computer: false })).status, 403);
  assert.equal((await call('POST', '/api/chat/confirm', { proposalId }, { tokenOverride: 'wrong' })).status, 401);

  const other = await app.addUser({ username: 'ravi', displayName: 'Ravi' });
  const otherToken = await app.signIn('ravi', other.password);
  assert.equal((await call('POST', '/api/chat/confirm', { proposalId }, { tokenOverride: otherToken })).status, 404);
  assert.equal((await call('POST', '/api/chat/confirm', { proposalId: randomUUID() })).status, 404);
  assert.equal((await call('POST', '/api/chat/confirm', { proposalId: 'abc' })).status, 400);

  app.advance(11 * app.MINUTE);
  const expired = await call('POST', '/api/chat/confirm', { proposalId });
  assert.equal(expired.status, 410);
  assert.equal((await call('GET', '/api/rates/history')).body.rates.length, 1);
});

test('bad rates, unknown purities and future dates are refused before any suggestion exists', async (t) => {
  const { ask, llm } = await setup(t, [
    callTool('propose_set_rate', { metal: 'gold', purity: '22K', ratePerGramRupees: 7250.555 }),
    callTool('propose_set_rate', { metal: 'gold', purity: '99K', ratePerGramRupees: 7250 }),
    callTool('propose_set_rate', { metal: 'gold', purity: '22K', ratePerGramRupees: 7250, date: '2030-01-01' }),
    callTool('propose_set_rate', { metal: 'gold', purity: '22K', ratePerGramRupees: -5 }),
    say('Could not prepare it.'),
  ]);
  const { body } = await ask('Set a rate');
  assert.equal(body.proposal, null);
  const errors = llm.calls.at(-1).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content).error);
  assert.equal(errors.length, 4);
  assert.match(errors[0], /at most 2 decimals/);
  assert.match(errors[1], /no gold purity called "99K"/i);
  assert.match(errors[2], /future/);
  assert.match(errors[3], /positive amount/);
});

test('an invoice draft finds the customer and pieces for the screen, without telling the AI who they are', async (t) => {
  const { app, ask, llm } = await setup(t, [callTool('prepare_invoice_draft', { customer: 'Asha', itemCodes: ['GLD-000777', 'GLD-000778', 'NOPE-1'] }), say('The draft is ready.')]);
  const customer = await app.addCustomer({ name: 'Asha Verma', mobile: '9876543210' });
  const ring = await app.addItem({ name: 'Plain ring', item_code: 'GLD-000777' });
  await app.addItem({ name: 'Sold chain', item_code: 'GLD-000778', status: 'sold' });

  const { body } = await ask('Make an invoice for Asha with GLD-000777');
  assert.equal(body.draft.kind, 'invoice');
  assert.equal(body.draft.customer.id, customer.id);
  assert.deepEqual(body.draft.lines.map((line) => line.itemId), [ring.id]);
  const result = lastToolResult(llm.calls.at(-1).messages);
  assert.equal(result.customerFound, true);
  assert.equal(result.pieceCount, 1);
  assert.equal(result.problems.length, 2);
  assert.doesNotMatch(JSON.stringify(llm.calls), /Verma|9876543210/);
  // Nothing was created.
  assert.equal(await app.db('invoices').count({ n: '*' }).first().then((row) => row.n), 0);
});

test('an order draft with two matching customers leaves the choice to the person', async (t) => {
  const { app, ask } = await setup(t, [callTool('prepare_order_draft', { customer: 'Asha', description: 'Bangles 22K', deliveryDate: '2026-12-20' }), say('ok')]);
  await app.addCustomer({ name: 'Asha Verma', mobile: '9876500001' });
  await app.addCustomer({ name: 'Asha Rao', mobile: '9876500002' });
  const { body } = await ask('New order for Asha: bangles by 20 December');
  assert.deepEqual(body.draft, { kind: 'order', customer: null, notes: 'Bangles 22K', deliveryDate: '2026-12-20' });
  assert.equal(await app.db('orders').count({ n: '*' }).first().then((row) => row.n), 0);
});

test('wrong tool arguments from the model are reported back instead of crashing', async (t) => {
  const { ask, llm } = await setup(t, [callTool('get_sales_summary', { period: 'next century' }), callTool('no_such_tool', {}), say('Sorry.')]);
  const { status, body } = await ask('Sales?');
  assert.equal(status, 200);
  assert.equal(body.reply, 'Sorry.');
  const results = llm.calls.at(-1).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content));
  assert.ok(results.every((result) => typeof result.error === 'string'));
});

test('a model that keeps calling tools is stopped', async (t) => {
  const { ask, llm } = await setup(t, Array.from({ length: 10 }, () => callTool('get_rates', {})));
  const { status, body } = await ask('Loop');
  assert.equal(status, 200);
  assert.match(body.reply, /too many steps/);
  assert.equal(llm.calls.length, 5);
  assert.deepEqual(llm.calls.at(-1).toolNames, []);
});

test('the chat needs a signed-in person and a real question', async (t) => {
  const { app, ask } = await setup(t, [say('ok')]);
  assert.equal((await app.api('POST', '/api/chat/message', { body: { message: 'hi' } })).status, 401);
  assert.equal((await app.api('GET', '/api/chat/status')).status, 401);
  assert.equal((await ask('   ')).status, 400);
  assert.equal((await ask('x'.repeat(1001))).status, 400);
});

test('the status tells the screen whether actions can be prepared here', async (t) => {
  const { call } = await setup(t, []);
  const computer = await call('GET', '/api/chat/status');
  assert.deepEqual(computer.body, { running: true, modelReady: true, model: 'fake', canPrepareActions: true });
  const phone = await call('GET', '/api/chat/status', undefined, { computer: false });
  assert.equal(phone.body.canPrepareActions, false);
});

test('too many waiting questions are turned away politely', async (t) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const slow = { async status() { return {}; }, async chat() { await gate; return say('late'); } };
  const app = await startApp(t, { ai: { llm: slow } });
  const user = await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya', user.password);
  const send = () => app.api('POST', '/api/chat/message', { token, body: { message: 'hello' } });
  const pending = [send(), send(), send(), send(), send()];
  await new Promise((resolve) => setTimeout(resolve, 300));
  release();
  const statuses = (await Promise.all(pending)).map((result) => result.status).sort();
  assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
});

test('the AI being switched off gives a clear message, not a crash', async (t) => {
  const down = createOllamaClient({ fetchFn: async () => { throw new TypeError('fetch failed'); } });
  const app = await startApp(t, { ai: { llm: down } });
  const user = await app.addUser({ username: 'priya' });
  const token = await app.signIn('priya', user.password);
  const asked = await app.api('POST', '/api/chat/message', { token, body: { message: 'hello' } });
  assert.equal(asked.status, 503);
  assert.equal(asked.body.code, 'AI_UNAVAILABLE');
  const status = await app.api('GET', '/api/chat/status', { token });
  assert.equal(status.body.running, false);
});

test('the Ollama client sends the conversation and tools, and explains a missing model or a timeout', async () => {
  const sent = [];
  const ok = createOllamaClient({ model: 'qwen2.5:3b', fetchFn: async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ message: { role: 'assistant', content: 'hi' } }) }; } });
  const message = await ok.chat({ messages: [{ role: 'user', content: 'hello' }], tools: [] });
  assert.equal(message.content, 'hi');
  assert.equal(sent[0].url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(sent[0].body.model, 'qwen2.5:3b');
  assert.equal(sent[0].body.stream, false);

  const missing = createOllamaClient({ fetchFn: async () => ({ ok: false, status: 404, text: async () => '{"error":"model \\"qwen2.5:3b\\" not found"}' }) });
  await assert.rejects(missing.chat({ messages: [], tools: [] }), (error) => error.status === 503 && error.extra.code === 'AI_MODEL_MISSING');

  const slow = createOllamaClient({ fetchFn: async () => { const error = new Error('timeout'); error.name = 'TimeoutError'; throw error; } });
  await assert.rejects(slow.chat({ messages: [], tools: [] }), (error) => error.status === 504);

  const ready = createOllamaClient({ model: 'qwen2.5:3b', fetchFn: async () => ({ ok: true, json: async () => ({ models: [{ name: 'qwen2.5:3b' }] }) }) });
  assert.deepEqual(await ready.status(), { running: true, modelReady: true, model: 'qwen2.5:3b' });

  // Warming up loads the model; it quietly reports false when Ollama is off.
  assert.equal(await ready.warmUp(), true);
  assert.equal(await createOllamaClient({ fetchFn: async () => { throw new TypeError('fetch failed'); } }).warmUp(), false);
});
