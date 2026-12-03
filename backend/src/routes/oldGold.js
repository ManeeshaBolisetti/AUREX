const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const whole = (message, { min, max }) => z.number({ error: message }).int({ error: message }).min(min, { error: message }).max(max, { error: message });
const key = z.uuid({ error: 'The request code must be a UUID.' });
const version = z.number({ error: 'Send the version you were looking at.' }).int().min(1);
const notes = z.string().trim().max(300, { error: 'The notes are too long (300 characters at most).' });
const deduction = z.object({
  kind: z.enum(['amount', 'percent'], { error: 'Choose an amount or a percentage deduction.' }),
  value: whole('The deduction must be a whole number (paise, or basis points for a percentage).', { min: 0, max: 100_000_000_000 }),
}).refine((entry) => entry.kind !== 'percent' || entry.value <= 10000, { error: 'A percentage deduction cannot be more than 100%.' });

const createSchema = z.object({
  idempotencyKey: key,
  customerId: z.uuid({ error: 'Choose a customer.' }),
  kind: z.enum(['cash_purchase', 'exchange', 'advance_credit'], { error: 'Choose what is happening with the old gold.' }),
  metalCode: z.string({ error: 'Choose the metal.' }).trim().min(1).max(20),
  purity: z.string({ error: 'Choose the purity.' }).trim().min(1).max(20),
  grossWeightMg: whole('Weights are whole milligrams, more than zero.', { min: 1, max: 1_000_000_000 }),
  stoneWeightMg: whole('Weights are whole milligrams.', { min: 0, max: 1_000_000_000 }).optional(),
  ratePerGramPaise: whole('The rate must be whole paise per gram.', { min: 1, max: 1_000_000_000 }).optional(),
  deduction: deduction.optional(),
  paymentMethod: z.enum(['cash', 'upi', 'bank_transfer', 'other'], { error: 'Choose how the customer was paid.' }).optional(),
  notes: notes.optional(),
});
const testSchema = z.object({
  expectedVersion: version,
  testedPurity: z.string().trim().min(1).max(20).optional(),
  ratePerGramPaise: whole('The rate must be whole paise per gram.', { min: 1, max: 1_000_000_000 }).optional(),
  deduction: deduction.optional(),
  notes: notes.optional(),
});
const processSchema = z.object({
  expectedVersion: version,
  destination: z.enum(['stock', 'refiner'], { error: 'Choose where the gold goes.' }),
  poolId: z.uuid().optional(),
  notes: notes.optional(),
}).refine((entry) => entry.destination !== 'stock' || entry.poolId, { error: 'Choose the stock pool.' })
  .refine((entry) => entry.destination !== 'refiner' || (entry.notes && entry.notes.length > 0), { error: 'Write down who it was sold to and for how much.' });
const cancelSchema = z.object({ expectedVersion: version, reason: z.string({ error: 'Enter a reason.' }).trim().min(1, { error: 'Enter a reason.' }).max(200) });
const listQuery = z.object({
  customerId: z.uuid().optional(),
  status: z.enum(['received', 'tested', 'processed', 'cancelled']).optional(),
  kind: z.enum(['cash_purchase', 'exchange', 'advance_credit']).optional(),
  available: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });

// Old gold. Reading is open to any signed-in person; recording, testing, processing and
// cancelling it is computer-only because it moves money and value.
function oldGoldRoutes({ oldGold, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const computerOnly = [login, middleware.requireApprovedComputer];

  router.get('/', login, async (req, res) => {
    const { available, ...rest } = parseOrThrow(listQuery, req.query);
    res.json({ exchanges: await oldGold.list({ ...rest, available: available === 'true' }) });
  });

  router.get('/holdings', login, async (req, res) => {
    res.json({ holdings: await oldGold.holdings() });
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await oldGold.create(req.auth.user, parseOrThrow(createSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await oldGold.get(id));
  });

  router.post('/:id/test', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await oldGold.test(req.auth.user, id, parseOrThrow(testSchema, req.body || {})));
  });

  router.post('/:id/process', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await oldGold.process(req.auth.user, id, parseOrThrow(processSchema, req.body || {})));
  });

  router.post('/:id/cancel', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await oldGold.cancel(req.auth.user, id, parseOrThrow(cancelSchema, req.body || {})));
  });

  return router;
}

module.exports = { oldGoldRoutes };
