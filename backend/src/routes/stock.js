const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const whole = (message, { min, max }) => z.number({ error: message }).int({ error: message }).min(min, { error: message }).max(max, { error: message });
const reasonSchema = z.string({ error: 'Enter a reason.' }).trim().min(1, { error: 'Enter a reason.' }).max(200);

const adjustSchema = z.object({
  idempotencyKey: z.uuid({ error: 'The request code must be a UUID.' }),
  expectedVersion: z.number({ error: 'Send the version you were looking at.' }).int().min(1),
  weightChangeMg: z
    .number({ error: 'Enter the weight change in milligrams.' })
    .int({ error: 'The weight must be a whole number of milligrams.' })
    .refine((value) => value !== 0, { error: 'The change cannot be zero.' })
    .refine((value) => Math.abs(value) <= 1_000_000_000, { error: 'That weight is too large.' }),
  reason: reasonSchema,
});
const moveSchema = z.object({
  idempotencyKey: z.uuid({ error: 'The request code must be a UUID.' }),
  expectedVersion: z.number({ error: 'Send the version you were looking at.' }).int().min(1),
  type: z.enum(['add', 'remove', 'return'], { error: 'Choose add, remove or return.' }),
  weightMg: whole('Enter the weight in whole milligrams, more than zero.', { min: 1, max: 1_000_000_000 }),
  costPaise: whole('The cost must be whole paise.', { min: 0, max: 100_000_000_000 }).optional(),
  reason: reasonSchema,
});
const createPoolSchema = z.object({
  name: z.string({ error: 'Enter a name.' }).trim().min(1, { error: 'Enter a name.' }).max(80),
  metalCode: z.string({ error: 'Choose the metal.' }).trim().min(1).max(20),
  purity: z.string({ error: 'Choose the purity.' }).trim().min(1).max(20),
  poolType: z.enum(['bulk', 'old_metal']).optional(),
  notes: z.string().trim().max(200).optional(),
});
const reverseSchema = z.object({
  idempotencyKey: z.uuid({ error: 'The request code must be a UUID.' }),
  expectedVersion: z.number({ error: 'Send the version you were looking at.' }).int().min(1),
  reason: reasonSchema,
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });
const movementsQuery = z.object({
  itemId: z.uuid().optional(),
  poolId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

// Stock changes the connected phone or a computer may make. They are never queued offline.
// Selling stock is done through computer invoicing (a later phase), not here.
function stockRoutes({ stock, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();

  router.get('/summary', login, async (req, res) => {
    res.json(await stock.summary());
  });

  router.get('/pools', login, async (req, res) => {
    res.json({ pools: await stock.listPools() });
  });

  router.post('/pools', login, async (req, res) => {
    const input = parseOrThrow(createPoolSchema, req.body || {});
    const created = await stock.createPool(req.auth.user, input);
    res.status(201).json(await stock.getPool(created.id));
  });

  router.get('/pools/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await stock.getPool(id));
  });

  router.post('/pools/:id/adjustments', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const input = parseOrThrow(adjustSchema, req.body || {});
    const result = await stock.adjustPool(req.auth.user, id, input);
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.post('/pools/:id/movements', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const input = parseOrThrow(moveSchema, req.body || {});
    const result = await stock.moveInPool(req.auth.user, id, input);
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/movements', login, async (req, res) => {
    const filters = parseOrThrow(movementsQuery, req.query);
    res.json({ movements: await stock.movements(filters) });
  });

  router.post('/movements/:id/reverse', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const input = parseOrThrow(reverseSchema, req.body || {});
    const result = await stock.reverseMovement(req.auth.user, id, input);
    res.status(result.replayed ? 200 : 201).json(result);
  });

  return router;
}

module.exports = { stockRoutes };
