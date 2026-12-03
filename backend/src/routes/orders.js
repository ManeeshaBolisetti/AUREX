const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const whole = (message, { min, max }) => z.number({ error: message }).int({ error: message }).min(min, { error: message }).max(max, { error: message });
const key = z.uuid({ error: 'The request code must be a UUID.' });
const version = z.number({ error: 'Send the version you were looking at.' }).int().min(1);
const dateText = z.string().trim().refine((text) => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text, { error: 'The date must look like 2026-11-27.' });
const notes = z.string().trim().max(500, { error: 'The notes are too long (500 characters at most).' });

const item = z.object({
  description: z.string({ error: 'Describe the item.' }).trim().min(1, { error: 'Describe the item.' }).max(120, { error: 'The description is too long (120 characters at most).' }),
  metalCode: z.string({ error: 'Choose the metal.' }).trim().min(1).max(20),
  purity: z.string({ error: 'Choose the purity.' }).trim().min(1).max(20),
  expectedWeightMg: whole('Weights are whole milligrams, more than zero.', { min: 1, max: 1_000_000_000 }),
  making: z.object({
    method: z.enum(['percentage', 'per_gram', 'fixed'], { error: 'Choose how the making charge is worked out.' }),
    value: whole('The making charge must be a whole number (percentage in basis points, or paise).', { min: 0, max: 1_000_000_000 }),
  }),
  priceType: z.enum(['fixed', 'estimated'], { error: 'Choose a fixed or an estimated price.' }),
  amountPaise: whole('The price must be whole paise.', { min: 1, max: 100_000_000_000 }).optional(),
}).refine((entry) => entry.priceType !== 'fixed' || entry.amountPaise, { error: 'A fixed price needs an amount.' });

const createSchema = z.object({
  idempotencyKey: key,
  customerId: z.uuid({ error: 'Choose a customer.' }),
  expectedDeliveryDate: dateText.optional(),
  notes: notes.optional(),
  items: z.array(item, { error: 'Add at least one item.' }).min(1, { error: 'Add at least one item.' }).max(30, { error: 'An order can have at most 30 items.' }),
  advance: z.object({
    amountPaise: whole('The advance must be whole paise, more than zero.', { min: 1, max: 100_000_000_000 }),
    method: z.enum(['cash', 'upi', 'bank_transfer', 'other'], { error: 'Choose how the advance was paid.' }),
    reference: z.string().trim().max(80).optional(),
  }).optional(),
});
const updateSchema = z.object({ expectedVersion: version, expectedDeliveryDate: dateText.nullable().optional(), notes: notes.optional() });
const addItemSchema = z.object({ expectedVersion: version, item });
const statusSchema = z.object({
  expectedVersion: version,
  status: z.enum(['new', 'in_progress', 'ready', 'delivered', 'cancelled'], { error: 'Choose the new stage.' }),
  note: z.string().trim().max(200).optional(),
  reason: z.string().trim().min(1, { error: 'Enter a reason for cancelling the order.' }).max(200).optional(),
});
const listQuery = z.object({
  status: z.enum(['new', 'in_progress', 'ready', 'delivered', 'cancelled']).optional(),
  group: z.enum(['pending', 'completed']).optional(),
  customerId: z.uuid().optional(),
  search: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });
const itemIdSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }), itemId: z.uuid({ error: 'That is not a valid item.' }) });

// Orders. Anyone signed in may view them (the phone shows the stage of an order); booking and
// changing them is computer-only, checked by the backend itself.
function orderRoutes({ orders, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const computerOnly = [login, middleware.requireApprovedComputer];

  router.get('/', login, async (req, res) => {
    res.json({ orders: await orders.list(parseOrThrow(listQuery, req.query)) });
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await orders.create(req.auth.user, parseOrThrow(createSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await orders.get(id));
  });

  router.patch('/:id', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await orders.update(req.auth.user, id, parseOrThrow(updateSchema, req.body || {})));
  });

  router.post('/:id/items', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.status(201).json(await orders.addItem(req.auth.user, id, parseOrThrow(addItemSchema, req.body || {})));
  });

  router.put('/:id/items/:itemId', computerOnly, async (req, res) => {
    const { id, itemId } = parseOrThrow(itemIdSchema, req.params);
    res.json(await orders.updateItem(req.auth.user, id, itemId, parseOrThrow(addItemSchema, req.body || {})));
  });

  router.post('/:id/status', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await orders.changeStatus(req.auth.user, id, parseOrThrow(statusSchema, req.body || {})));
  });

  return router;
}

module.exports = { orderRoutes };
