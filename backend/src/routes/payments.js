const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const whole = (message, { min, max }) => z.number({ error: message }).int({ error: message }).min(min, { error: message }).max(max, { error: message });
const dateText = z.string().trim().refine((text) => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text, { error: 'The date must look like 2026-11-27.' });
const key = z.uuid({ error: 'The request code must be a UUID.' });
const reason = z.string({ error: 'Enter a reason.' }).trim().min(1, { error: 'Enter a reason.' }).max(200);

const common = {
  idempotencyKey: key,
  method: z.enum(['cash', 'upi', 'bank_transfer', 'other'], { error: 'Choose how the money was paid.' }),
  amountPaise: whole('Enter the amount in whole paise, more than zero.', { min: 1, max: 100_000_000_000 }),
  paidOn: dateText.optional(),
  reference: z.string().trim().max(80, { error: 'The reference is too long (80 characters at most).' }).optional(),
  notes: z.string().trim().max(200, { error: 'The notes are too long (200 characters at most).' }).optional(),
};
const paymentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('invoice_payment'), invoiceId: z.uuid({ error: 'Choose an invoice.' }), ...common }),
  z.object({ kind: z.literal('advance'), orderId: z.uuid({ error: 'Choose an order.' }), ...common }),
  z.object({ kind: z.literal('refund'), invoiceId: z.uuid().optional(), orderId: z.uuid().optional(), ...common })
    .refine((entry) => Boolean(entry.invoiceId) !== Boolean(entry.orderId), { error: 'A refund is for one invoice or one order.' }),
  z.object({ kind: z.literal('supplier_payment'), supplierId: z.uuid({ error: 'Choose a supplier.' }), purchaseId: z.uuid().optional(), ...common }),
], { error: 'Choose the kind of payment.' });

const reverseSchema = z.object({ idempotencyKey: key.optional(), reason });
const listQuery = z.object({
  customerId: z.uuid().optional(),
  supplierId: z.uuid().optional(),
  invoiceId: z.uuid().optional(),
  orderId: z.uuid().optional(),
  direction: z.enum(['in', 'out']).optional(),
  limit: z.coerce.number().int().min(1).max(300).optional(),
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });

// Payments. Anyone signed in may read them (including the phone). Recording, refunding and
// reversing money is computer-only: the backend checks the approved computer itself.
function paymentRoutes({ payments, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const computerOnly = [login, middleware.requireApprovedComputer];

  router.get('/', login, async (req, res) => {
    res.json({ payments: await payments.list(parseOrThrow(listQuery, req.query)) });
  });

  router.get('/outstanding', login, async (req, res) => {
    res.json(await payments.outstanding());
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await payments.record(req.auth.user, parseOrThrow(paymentSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.post('/:id/reverse', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const result = await payments.reverse(req.auth.user, id, parseOrThrow(reverseSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  return router;
}

module.exports = { paymentRoutes };
