const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const name = z.string({ error: 'Enter the customer\'s name.' }).trim().min(1, { error: 'Enter the customer\'s name.' }).max(80, { error: 'The name is too long (80 characters at most).' });
const mobile = z.string().trim().max(25, { error: 'The mobile number is too long.' });
const address = z.string().trim().max(200, { error: 'The address is too long (200 characters at most).' });
const notes = z.string().trim().max(500, { error: 'The notes are too long (500 characters at most).' });

const createSchema = z.object({
  idempotencyKey: z.uuid({ error: 'The request code must be a UUID.' }),
  name,
  mobile: mobile.optional(),
  address: address.optional(),
  notes: notes.optional(),
  allowDuplicateMobile: z.boolean().optional(),
});
const updateSchema = z.object({
  expectedVersion: z.number({ error: 'Send the version you were looking at.' }).int().min(1),
  name: name.optional(),
  mobile: mobile.optional(),
  address: address.optional(),
  notes: notes.optional(),
  isActive: z.boolean().optional(),
  allowDuplicateMobile: z.boolean().optional(),
});
const listQuery = z.object({
  search: z.string().trim().max(60).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });

// Customers. Any signed-in person (computer or connected phone) may look customers up; the
// phone shows them but the website adds and edits them.
function customerRoutes({ customers, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();

  router.get('/', login, async (req, res) => {
    const { includeInactive, ...rest } = parseOrThrow(listQuery, req.query);
    res.json({ customers: await customers.list({ ...rest, includeInactive: includeInactive === 'true' }) });
  });

  router.post('/', login, async (req, res) => {
    const result = await customers.create(req.auth.user, parseOrThrow(createSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await customers.profile(id));
  });

  router.patch('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await customers.update(req.auth.user, id, parseOrThrow(updateSchema, req.body || {})));
  });

  return router;
}

module.exports = { customerRoutes };
