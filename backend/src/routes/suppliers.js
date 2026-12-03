const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const key = z.uuid({ error: 'The request code must be a UUID.' });
const name = z.string({ error: 'Enter the supplier\'s name.' }).trim().min(1, { error: 'Enter the supplier\'s name.' }).max(80, { error: 'The name is too long (80 characters at most).' });
const contact = z.string().trim().max(40, { error: 'The contact number is too long.' });
const address = z.string().trim().max(200, { error: 'The address is too long (200 characters at most).' });
const notes = z.string().trim().max(500, { error: 'The notes are too long (500 characters at most).' });
const dateText = z.string().trim().refine((text) => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text, { error: 'The date must look like 2026-11-27.' });

const createSchema = z.object({ idempotencyKey: key, name, contactNumber: contact.optional(), address: address.optional(), notes: notes.optional() });
const updateSchema = z.object({
  expectedVersion: z.number({ error: 'Send the version you were looking at.' }).int().min(1),
  name: name.optional(), contactNumber: contact.optional(), address: address.optional(), notes: notes.optional(), isActive: z.boolean().optional(),
});
const purchaseSchema = z.object({
  idempotencyKey: key,
  type: z.enum(['purchase', 'return'], { error: 'Choose a purchase or a return.' }).optional(),
  purchaseDate: dateText.optional(),
  referenceNo: z.string().trim().max(60, { error: 'The reference is too long (60 characters at most).' }).optional(),
  totalPaise: z.number({ error: 'Enter the total in whole paise.' }).int({ error: 'Enter the total in whole paise.' }).min(1, { error: 'The total must be more than zero.' }).max(100_000_000_000, { error: 'That total is too large.' }),
  notes: z.string().trim().max(200).optional(),
});
const cancelSchema = z.object({ reason: z.string({ error: 'Enter a reason.' }).trim().min(1, { error: 'Enter a reason.' }).max(200) });
const listQuery = z.object({ search: z.string().trim().max(60).optional(), includeInactive: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(200).optional() });
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });

// Suppliers and the bills received from them. Reading is open to any signed-in person; adding or
// changing suppliers and recording purchases is computer-only (like all money records).
function supplierRoutes({ suppliers, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const computerOnly = [login, middleware.requireApprovedComputer];

  router.get('/', login, async (req, res) => {
    const { includeInactive, ...rest } = parseOrThrow(listQuery, req.query);
    res.json({ suppliers: await suppliers.list({ ...rest, includeInactive: includeInactive === 'true' }) });
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await suppliers.create(req.auth.user, parseOrThrow(createSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.post('/purchases/:id/cancel', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const { supplierId } = await suppliers.cancelPurchase(req.auth.user, id, parseOrThrow(cancelSchema, req.body || {}));
    res.json(await suppliers.profile(supplierId));
  });

  router.get('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await suppliers.profile(id));
  });

  router.patch('/:id', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await suppliers.update(req.auth.user, id, parseOrThrow(updateSchema, req.body || {})));
  });

  router.post('/:id/purchases', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const result = await suppliers.addPurchase(req.auth.user, id, parseOrThrow(purchaseSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json({ replayed: result.replayed, ...(await suppliers.profile(id)) });
  });

  return router;
}

module.exports = { supplierRoutes };
