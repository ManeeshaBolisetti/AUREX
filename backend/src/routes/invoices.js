const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');
const { renderInvoicePdf } = require('../services/invoicePdf');

const whole = (message, { min, max }) => z.number({ error: message }).int({ error: message }).min(min, { error: message }).max(max, { error: message });

const making = z.object({
  method: z.enum(['percentage', 'per_gram', 'fixed'], { error: 'Choose how the making charge is worked out.' }),
  // percentage: basis points (1200 = 12%); per_gram and fixed: paise.
  value: whole('The making charge must be a whole number (percentage in basis points, or paise).', { min: 0, max: 1_000_000_000 }),
});
const lineBase = {
  ratePerGramPaise: whole('The rate must be whole paise per gram.', { min: 1, max: 1_000_000_000 }).optional(),
  making,
};
const lineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('item'), itemId: z.uuid({ error: 'That is not a valid item.' }), ...lineBase }),
  z.object({ kind: z.literal('pool'), poolId: z.uuid({ error: 'That is not a valid stock pool.' }), weightMg: whole('Weights are whole milligrams, more than zero.', { min: 1, max: 1_000_000_000 }), ...lineBase }),
  z.object({
    kind: z.literal('custom'),
    description: z.string({ error: 'Enter a description for the line.' }).trim().min(1, { error: 'Enter a description for the line.' }).max(120),
    metalCode: z.string({ error: 'Choose the metal.' }).trim().min(1).max(20),
    purity: z.string({ error: 'Choose the purity.' }).trim().min(1).max(20),
    grossWeightMg: whole('Weights are whole milligrams, more than zero.', { min: 1, max: 1_000_000_000 }),
    stoneWeightMg: whole('Weights are whole milligrams.', { min: 0, max: 1_000_000_000 }).optional(),
    orderItemId: z.uuid({ error: 'That is not a valid order item.' }).optional(),
    ...lineBase,
  }),
], { error: 'Each line must be an item, a stock pool or a custom line.' });

const discount = z.object({
  kind: z.enum(['amount', 'percent'], { error: 'Choose an amount or a percentage discount.' }),
  value: whole('The discount must be a whole number (paise, or basis points for a percentage).', { min: 0, max: 100_000_000_000 }),
}).refine((entry) => entry.kind !== 'percent' || entry.value <= 10000, { error: 'A percentage discount cannot be more than 100%.' });

const lines = z.array(lineSchema, { error: 'Add at least one line.' }).min(1, { error: 'Add at least one line.' }).max(50, { error: 'An invoice can have at most 50 lines.' });
const pricing = {
  lines,
  discount: discount.optional(),
  otherChargesPaise: whole('Other charges must be whole paise.', { min: 0, max: 100_000_000_000 }).optional(),
};
const notes = z.string().trim().max(500, { error: 'The notes are too long (500 characters at most).' });
const key = z.uuid({ error: 'The request code must be a UUID.' });

const previewSchema = z.object({ ...pricing, quote: z.boolean().optional(), orderId: z.uuid().optional() });
const invoiceSchema = z.object({
  idempotencyKey: key,
  customerId: z.uuid({ error: 'Choose a customer.' }),
  estimateId: z.uuid().optional(),
  orderId: z.uuid().optional(),
  advanceAppliedPaise: whole('The advance must be whole paise.', { min: 0, max: 100_000_000_000 }).optional(),
  exchangeIds: z.array(z.uuid({ error: 'That is not a valid old gold record.' })).max(10, { error: 'At most 10 old gold records can be credited on one invoice.' }).optional(),
  ...pricing,
  receivedPaise: whole('The amount received must be whole paise.', { min: 0, max: 100_000_000_000 }).optional(),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'other'], { error: 'Choose how the payment was made.' }).optional(),
  paymentReference: z.string().trim().max(80).optional(),
  notes: notes.optional(),
});
const estimateSchema = z.object({
  idempotencyKey: key,
  customerId: z.uuid().optional(),
  lines,
  discount: discount.optional(),
  notes: notes.optional(),
});
const cancelSchema = z.object({ reason: z.string({ error: 'Enter a reason.' }).trim().min(1, { error: 'Enter a reason.' }).max(200) });
const listQuery = z.object({
  search: z.string().trim().max(60).optional(),
  status: z.string().trim().max(20).optional(),
  customerId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });

// Invoices and estimates. Viewing (and the PDF) is open to any signed-in person, including the
// connected phone. Making, previewing and cancelling them is computer-only: the backend checks the
// approved computer itself and never trusts what the app says about its device.
function invoiceRoutes({ db, invoices, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const computerOnly = [login, middleware.requireApprovedComputer];

  router.get('/', login, async (req, res) => {
    res.json({ invoices: await invoices.list(parseOrThrow(listQuery, req.query)) });
  });

  router.post('/preview', computerOnly, async (req, res) => {
    res.json(await invoices.preview(parseOrThrow(previewSchema, req.body || {})));
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await invoices.create(req.auth.user, parseOrThrow(invoiceSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await invoices.get(id));
  });

  // The PDF is built from the saved invoice every time it is asked for; it is not stored.
  router.get('/:id/pdf', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const detail = await invoices.get(id);
    const shop = await db('settings').where({ key: 'shop_name' }).first();
    const pdf = await renderInvoicePdf(detail, { shopName: shop ? shop.value : 'AUREX' });
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `inline; filename="${detail.invoice.number.replace(/[^A-Za-z0-9-]/g, '-')}.pdf"`);
    res.send(pdf);
  });

  router.post('/:id/cancel', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await invoices.cancel(req.auth.user, id, parseOrThrow(cancelSchema, req.body || {})));
  });

  return router;
}

function estimateRoutes({ estimates, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const computerOnly = [login, middleware.requireApprovedComputer];

  router.get('/', login, async (req, res) => {
    res.json({ estimates: await estimates.list(parseOrThrow(listQuery, req.query)) });
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await estimates.create(req.auth.user, parseOrThrow(estimateSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await estimates.get(id));
  });

  router.post('/:id/cancel', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await estimates.cancel(req.auth.user, id, parseOrThrow(cancelSchema, req.body || {})));
  });

  return router;
}

module.exports = { invoiceRoutes, estimateRoutes };
