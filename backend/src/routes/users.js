const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });

// Staff accounts. Every route here needs an approved shop computer.
function userRoutes({ users, middleware }) {
  const router = express.Router();
  router.use(middleware.requireLogin(), middleware.requireApprovedComputer);

  router.get('/', async (req, res) => {
    res.json({ users: await users.list() });
  });

  router.post('/', async (req, res) => {
    const created = await users.create(req.auth.user, req.body || {});
    res.status(201).json({ user: created });
  });

  router.post('/:id/reset-password', async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    await users.resetPassword(req.auth.user, id, (req.body || {}).newPassword);
    res.json({ ok: true });
  });

  router.post('/:id/deactivate', async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    await users.setActive(req.auth.user, id, false);
    res.json({ ok: true });
  });

  router.post('/:id/activate', async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    await users.setActive(req.auth.user, id, true);
    res.json({ ok: true });
  });

  return router;
}

module.exports = { userRoutes };
