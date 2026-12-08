const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { HttpError } = require('../../utils/httpError');
const { parseRupeesToPaise, formatRupeesIndian, formatGrams } = require('../../utils/money');
const { latestRates, listPurities } = require('../rates');
const { localDate } = require('../invoices');

const rupees = (paise) => `Rs. ${formatRupeesIndian(paise)}`;
const grams = (mg) => `${formatGrams(mg)} g`;

const addDays = (dateText, days) => {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const PROPOSAL_MINUTES = 10;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must look like 2026-12-03.');
const PERIODS = ['today', 'yesterday', 'last_7_days', 'this_month', 'last_month', 'this_year'];

const periodArgs = z.object({ period: z.enum(PERIODS).optional(), from: DATE.optional(), to: DATE.optional() });

// The tools the AI assistant may use. The AI never reads the database itself: it can only ask for
// one of these, and each one returns a small answer whose money and weights are already written
// as text ("Rs. 7,250.50", "12.345 g"), so the AI does not have to calculate or convert anything.
//
// Privacy: customer names, phone numbers and addresses are never returned to the AI. Questions
// about customers are answered with totals and counts only.
//
// Tools marked "computerOnly" are offered only to an approved shop computer (profit, and anything
// that can change data). The tools that change data never change anything themselves: they only
// prepare a "proposal" that the person must confirm with a button (see chat.js and routes/chat.js).
function createTools({ db, stock, items, customers, payments, oldGold, orders, reports, clock = () => new Date() }) {
  const proposals = new Map();

  function rangeOf({ period, from, to }) {
    const today = localDate(clock());
    if (from || to) {
      const start = from || to;
      const end = to || from;
      if (start > end) throw new HttpError(400, 'The start date must not be after the end date.');
      return { from: start, to: end, label: start === end ? start : `${start} to ${end}` };
    }
    const month = today.slice(0, 7);
    switch (period || 'today') {
      case 'yesterday': { const day = addDays(today, -1); return { from: day, to: day, label: `yesterday (${day})` }; }
      case 'last_7_days': return { from: addDays(today, -6), to: today, label: 'the last 7 days' };
      case 'this_month': return { from: `${month}-01`, to: today, label: 'this month so far' };
      case 'last_month': {
        const lastDay = addDays(`${month}-01`, -1);
        return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay, label: `last month (${lastDay.slice(0, 7)})` };
      }
      case 'this_year': return { from: `${today.slice(0, 4)}-01-01`, to: today, label: 'this year so far' };
      default: return { from: today, to: today, label: `today (${today})` };
    }
  }

  const definitions = [
    {
      name: 'get_rates',
      description: 'Get the latest gold and silver rate per gram for each purity (for example 22K gold). Use for any question about today\'s rate or price of gold or silver.',
      parameters: z.object({ metal: z.string().optional() }),
      properties: { metal: { type: 'string', description: 'Optional: GOLD or SILVER. Leave empty for all.' } },
      async run({ metal }) {
        const all = await latestRates(db);
        const wanted = metal ? metal.trim().toLowerCase() : '';
        const rates = all.filter((rate) => !wanted || rate.metalCode.toLowerCase() === wanted || rate.metalName.toLowerCase() === wanted);
        const today = localDate(clock());
        return {
          today,
          rates: rates.map((rate) => ({ metal: rate.metalName, purity: rate.purity, ratePerGram: rupees(rate.ratePerGramPaise), date: rate.effectiveDate, enteredToday: rate.effectiveDate === today })),
          note: rates.length === 0 ? 'No rate has been entered yet.' : undefined,
        };
      },
    },
    {
      name: 'get_stock_summary',
      description: 'Get how much stock the shop has now: number of pieces and total weight for each metal and purity, plus metal held by weight in pools. Use for questions like "how much gold stock do we have".',
      parameters: z.object({}),
      properties: {},
      async run() {
        const totals = await stock.summary();
        const byPurity = new Map();
        const add = (row, pieces, weightMg) => {
          const key = `${row.metalName}|${row.purity}`;
          const entry = byPurity.get(key) || { metal: row.metalName, purity: row.purity, pieces: 0, weightMg: 0 };
          entry.pieces += pieces;
          entry.weightMg += weightMg;
          byPurity.set(key, entry);
        };
        totals.items.forEach((row) => add(row, row.pieces, row.netWeightMg));
        totals.pools.forEach((row) => add(row, 0, row.weightMg));
        return { stock: [...byPurity.values()].map((entry) => ({ metal: entry.metal, purity: entry.purity, pieces: entry.pieces, totalNetWeight: grams(entry.weightMg) })) };
      },
    },
    {
      name: 'find_items',
      description: 'Look up jewellery pieces in stock by item code (like GLD-000012) or part of the name (like "ring" or "chain"). Tells whether a piece is available or sold.',
      parameters: z.object({ search: z.string().trim().min(1).max(60), status: z.enum(['available', 'sold']).optional() }),
      properties: { search: { type: 'string', description: 'Item code or part of the name.' }, status: { type: 'string', enum: ['available', 'sold'], description: 'Optional filter.' } },
      async run({ search, status }) {
        const found = await items.listItems({ search, status, limit: 8 });
        return {
          count: found.length,
          items: found.map((item) => ({ code: item.code, name: item.name, metal: item.metalName, purity: item.purity, netWeight: grams(item.netWeightMg), status: item.status })),
          note: found.length === 0 ? 'No matching item.' : found.length === 8 ? 'Only the first 8 are shown.' : undefined,
        };
      },
    },
    {
      name: 'get_pool_stock',
      description: 'Get the metal kept by weight in pools (loose gold, silver, old metal), with the weight in each pool.',
      parameters: z.object({}),
      properties: {},
      async run() {
        const pools = await stock.listPools();
        return { pools: pools.map((pool) => ({ name: pool.name, metal: pool.metalName, purity: pool.purity, weight: grams(pool.weightMg) })) };
      },
    },
    {
      name: 'get_sales_summary',
      description: 'Get sales: number of invoices issued and the sales amount for a period. Use for "how much did we sell today / this month".',
      parameters: periodArgs,
      properties: {
        period: { type: 'string', enum: PERIODS, description: 'Choose a period. Default is today.' },
        from: { type: 'string', description: 'Optional start date YYYY-MM-DD (use with to).' },
        to: { type: 'string', description: 'Optional end date YYYY-MM-DD.' },
      },
      async run(args) {
        const range = rangeOf(args);
        const row = await db('invoices').where('status', 'issued').whereBetween('invoice_date', [range.from, range.to])
          .select(db.raw('count(*) as count'), db.raw('coalesce(sum(total_paise - tax_amount_paise), 0) as sales'), db.raw('coalesce(sum(total_paise), 0) as billed')).first();
        const received = await db('payments').whereNotNull('customer_id').whereBetween('paid_on', [range.from, range.to])
          .groupBy('direction').select('direction').sum({ paise: 'amount_paise' });
        const sumOf = (direction) => (received.find((entry) => entry.direction === direction) || { paise: 0 }).paise;
        return {
          period: range.label,
          invoicesIssued: row.count,
          salesWithoutTax: rupees(row.sales),
          totalBilledWithTax: rupees(row.billed),
          moneyReceivedFromCustomers: rupees(sumOf('in') - sumOf('out')),
        };
      },
    },
    {
      name: 'get_outstanding',
      description: 'Get how much money customers still owe the shop (total and number of customers). Customer names are not available.',
      parameters: z.object({}),
      properties: {},
      async run() {
        const owing = await payments.outstanding();
        return { totalOwed: rupees(owing.totalPaise), customersOwing: owing.customers.length, oldestUnpaidInvoiceDate: owing.customers.map((entry) => entry.oldestInvoiceDate).sort()[0] || null };
      },
    },
    {
      name: 'get_orders_summary',
      description: 'Get customer orders that are still open: how many are new, in progress, ready, overdue or due within 7 days.',
      parameters: z.object({}),
      properties: {},
      async run() {
        const today = localDate(clock());
        const soon = addDays(today, 7);
        const open = await db('orders').whereIn('status', ['new', 'in_progress', 'ready']).select('status', 'expected_delivery_date');
        const dated = open.filter((row) => row.expected_delivery_date);
        const count = (status) => open.filter((row) => row.status === status).length;
        return {
          openOrders: open.length,
          new: count('new'),
          inProgress: count('in_progress'),
          ready: count('ready'),
          overdue: dated.filter((row) => row.expected_delivery_date < today).length,
          dueWithin7Days: dated.filter((row) => row.expected_delivery_date >= today && row.expected_delivery_date <= soon).length,
        };
      },
    },
    {
      name: 'get_old_gold',
      description: 'Get the old gold and silver bought from customers that is currently held, by metal and purity, with weight.',
      parameters: z.object({}),
      properties: {},
      async run() {
        const holdings = await oldGold.holdings();
        return { holdings: holdings.map((group) => ({ metal: group.metal, purity: group.purity, weight: grams(group.weightMg) })) };
      },
    },
    {
      name: 'get_profit',
      description: 'Get profit and loss for a period: sales, cost of goods, gross profit, expenses, net profit. Only for the shop computer.',
      computerOnly: true,
      parameters: periodArgs,
      properties: {
        period: { type: 'string', enum: PERIODS, description: 'Choose a period. Default is this month.' },
        from: { type: 'string', description: 'Optional start date YYYY-MM-DD (use with to).' },
        to: { type: 'string', description: 'Optional end date YYYY-MM-DD.' },
      },
      async run(args) {
        const range = args.period || args.from || args.to ? rangeOf(args) : rangeOf({ period: 'this_month' });
        const report = await reports.profitAndLoss({ from: range.from, to: range.to });
        return {
          period: range.label,
          invoices: report.sales.invoiceCount,
          sales: rupees(report.sales.revenuePaise),
          costOfGoods: rupees(report.costOfGoodsPaise),
          grossProfit: rupees(report.grossProfitPaise),
          expenses: rupees(report.expenses.totalPaise),
          netProfit: rupees(report.netProfitPaise),
          warning: report.withoutCost.lineCount > 0 ? `${report.withoutCost.lineCount} made-to-order line(s) have no recorded cost, so profit may look higher than it is.` : undefined,
        };
      },
    },
    {
      name: 'propose_set_rate',
      description: 'Prepare a NEW rate per gram for one metal and purity (for example set 22K gold to 7250 rupees). This does not save anything: the person must press Confirm afterwards. Only for the shop computer.',
      computerOnly: true,
      parameters: z.object({ metal: z.string().trim().min(1).max(20), purity: z.string().trim().min(1).max(20), ratePerGramRupees: z.union([z.number(), z.string()]), date: DATE.optional() }),
      properties: {
        metal: { type: 'string', description: 'GOLD or SILVER.' },
        purity: { type: 'string', description: 'For example 22K or 24K.' },
        ratePerGramRupees: { type: 'number', description: 'Rate per gram in rupees, for example 7250.5.' },
        date: { type: 'string', description: 'Optional date YYYY-MM-DD. Default is today.' },
      },
      async run({ metal, purity, ratePerGramRupees, date }, context) {
        const paise = parseRupeesToPaise(ratePerGramRupees);
        if (paise === null || paise < 1) return { error: 'The rate must be a positive amount in rupees with at most 2 decimals.' };
        const known = await listPurities(db);
        const sameMetal = (entry) => entry.metalCode.toLowerCase() === metal.toLowerCase() || entry.metalName.toLowerCase() === metal.toLowerCase();
        const found = known.find((entry) => sameMetal(entry) && entry.purity.toLowerCase() === purity.toLowerCase());
        if (!found) return { error: `There is no ${metal} purity called "${purity}". Known: ${known.map((entry) => `${entry.metalName} ${entry.purity}`).join(', ')}.` };
        const today = localDate(clock());
        if (date && date > today) return { error: 'A rate cannot be dated in the future.' };
        const effectiveDate = date || today;
        const proposal = {
          id: randomUUID(),
          kind: 'set_rate',
          userId: context.user.id,
          input: { metalCode: found.metalCode, purity: found.purity, ratePerGramPaise: paise, effectiveDate },
          summary: `Set ${found.metalName} ${found.purity} to ${rupees(paise)} per gram, dated ${effectiveDate}`,
          expiresAt: clock().getTime() + PROPOSAL_MINUTES * 60 * 1000,
        };
        proposals.set(proposal.id, proposal);
        context.proposal = { id: proposal.id, kind: proposal.kind, summary: proposal.summary };
        return { prepared: true, summary: proposal.summary, next: 'A card with a Confirm button is now shown to the person. Say in one short sentence that the change is prepared and waits for their confirmation. It is NOT saved yet.' };
      },
    },
    {
      name: 'prepare_invoice_draft',
      description: 'Prepare a draft invoice: find the customer and the stock pieces by item code, then open the normal Invoice screen pre-filled. Nothing is saved or issued. Only for the shop computer.',
      computerOnly: true,
      parameters: z.object({ customer: z.string().trim().max(60).optional(), itemCodes: z.array(z.string().trim().min(1).max(30)).max(20).optional(), notes: z.string().trim().max(300).optional() }),
      properties: {
        customer: { type: 'string', description: 'Customer name or mobile number as the person said it.' },
        itemCodes: { type: 'array', items: { type: 'string' }, description: 'Item codes such as GLD-000012.' },
        notes: { type: 'string', description: 'Optional notes.' },
      },
      async run({ customer, itemCodes = [], notes }, context) {
        const draft = { kind: 'invoice', customer: null, lines: [], notes: notes || '' };
        const problems = [];
        if (customer) draft.customer = await pickCustomer(customer, problems);
        for (const code of itemCodes) {
          try {
            const item = await items.findByCode(code);
            if (item.status !== 'available') problems.push(`${item.code} is ${item.status}, not available.`);
            else draft.lines.push({ itemId: item.id, label: `${item.code}  ${item.name}`, netWeightMg: item.netWeightMg, detail: `${item.metalName} ${item.purity}` });
          } catch (error) {
            if (error instanceof HttpError && error.status === 404) problems.push(`No item has the code ${code}.`);
            else throw error;
          }
        }
        context.draft = draft;
        return { prepared: true, customerFound: Boolean(draft.customer), pieceCount: draft.lines.length, problems, next: 'A button to open the draft is shown to the person. Say in one short sentence that the draft is ready and they review and issue it on the Invoice screen. Nothing is issued yet.' };
      },
    },
    {
      name: 'prepare_order_draft',
      description: 'Prepare a draft customer order: find the customer, note what was ordered and the delivery date, then open the normal New order screen pre-filled. Nothing is saved. Only for the shop computer.',
      computerOnly: true,
      parameters: z.object({ customer: z.string().trim().max(60).optional(), description: z.string().trim().max(300).optional(), deliveryDate: DATE.optional() }),
      properties: {
        customer: { type: 'string', description: 'Customer name or mobile number as the person said it.' },
        description: { type: 'string', description: 'What the customer wants made.' },
        deliveryDate: { type: 'string', description: 'Optional expected delivery date YYYY-MM-DD.' },
      },
      async run({ customer, description, deliveryDate }, context) {
        const draft = { kind: 'order', customer: null, notes: description || '', deliveryDate: deliveryDate || '' };
        const problems = [];
        if (customer) draft.customer = await pickCustomer(customer, problems);
        context.draft = draft;
        return { prepared: true, customerFound: Boolean(draft.customer), problems, next: 'A button to open the draft is shown to the person. Say in one short sentence that the draft is ready and they add the items and save it on the New order screen. Nothing is saved yet.' };
      },
    },
  ];

  // A single clear match is filled in for the person to check on screen. Names go to the screen
  // only, never back to the AI.
  async function pickCustomer(text, problems) {
    const matches = await customers.list({ search: text, limit: 5 });
    if (matches.length === 1) return { id: matches[0].id, name: matches[0].name, mobile: matches[0].mobile };
    problems.push(matches.length === 0 ? 'No customer matched that name or number.' : 'More than one customer matched; the person must choose on the screen.');
    return null;
  }

  const byName = new Map(definitions.map((definition) => [definition.name, definition]));

  // The tools in the form Ollama expects, for a shop computer or for a phone.
  function listFor({ computer }) {
    return definitions
      .filter((definition) => computer || !definition.computerOnly)
      .map((definition) => ({
        type: 'function',
        function: { name: definition.name, description: definition.description, parameters: { type: 'object', properties: definition.properties } },
      }));
  }

  // Runs one tool the AI asked for. Problems come back as a short message for the AI instead of
  // stopping the whole chat, so it can explain them or ask the person.
  async function run(name, args, context) {
    const definition = byName.get(name);
    if (!definition || (definition.computerOnly && !context.computer)) return { error: `The tool "${name}" is not available.` };
    const parsed = definition.parameters.safeParse(args || {});
    if (!parsed.success) return { error: parsed.error.issues.map((issue) => issue.message).join(' ') };
    try {
      return await definition.run(parsed.data, context);
    } catch (error) {
      if (error instanceof HttpError) return { error: error.message };
      throw error;
    }
  }

  // Takes a prepared proposal out for the Confirm button. It must belong to the same person, be
  // unexpired, and is checked again by the real service when it is saved.
  function takeProposal(id, user) {
    const proposal = proposals.get(id);
    if (!proposal || proposal.userId !== user.id) throw new HttpError(404, 'That suggestion was not found. Ask the assistant again.', { code: 'PROPOSAL_NOT_FOUND' });
    if (proposal.expiresAt < clock().getTime()) {
      proposals.delete(id);
      throw new HttpError(410, 'That suggestion has expired. Ask the assistant again.', { code: 'PROPOSAL_EXPIRED' });
    }
    return proposal;
  }

  function forget() {
    const now = clock().getTime();
    for (const [id, proposal] of proposals) if (proposal.expiresAt < now) proposals.delete(id);
  }

  return { listFor, run, takeProposal, forget, rupees };
}

module.exports = { createTools };
