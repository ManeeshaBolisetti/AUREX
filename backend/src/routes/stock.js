const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const adjustSchema = z.object({
  idempotencyKey: z.uuid({ error: 'The request code must be a UUID.' }),
  expectedVersion: z.number({ error: 'Send the version you were looking at.' }).int().min(1),
  weightChangeMg: z
    .number({ error: 'Enter the weight change in milligrams.' })
    .int({ error: 'The weight must be a whole number of milligrams.' })
    .refine((value) => value !== 0, { error: 'The change cannot be zero.' })
    .refine((value) => Math.abs(value) <= 1_000_000_000, { error: 'That weight is too large.' }),
  reason: z.string({ error: 'Enter a reason.' }).trim().min(1, { error: 'Enter a reason.' }).max(200),
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });

// Stock changes the connected phone or a computer may make. They are never queued offline.
// Selling stock is done through computer invoicing (a later phase), not here.
function stockRoutes({ stock, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();

  router.get('/pools', login, async (req, res) => {
    res.json({ pools: await stock.listPools() });
  });

  router.post('/pools/:id/adjustments', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const input = parseOrThrow(adjustSchema, req.body || {});
    const result = await stock.adjustPool(req.auth.user, id, input);
    res.status(result.replayed ? 200 : 201).json(result);
  });

  return router;
}

module.exports = { stockRoutes };
