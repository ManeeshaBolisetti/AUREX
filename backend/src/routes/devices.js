const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });
const pairSchema = z.object({
  code: z.string({ error: 'Enter the code.' }).max(50),
  name: z.string().trim().max(60).optional(),
});

// Approved shop computers.
function deviceRoutes({ devices, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const computerOnly = [login, middleware.requireApprovedComputer];

  // Any logged-in person can approve the computer they are sitting at, using a code that was
  // made on an approved computer. That is why this route does not need an approved computer.
  router.post('/pair', login, async (req, res) => {
    const input = parseOrThrow(pairSchema, req.body || {});
    const result = await devices.pair(req.auth.user, input, { ip: req.ip, userAgent: req.headers['user-agent'] });
    res.status(201).json(result);
  });

  router.get('/', computerOnly, async (req, res) => {
    res.json({ devices: await devices.list() });
  });

  router.post('/pairing-codes', computerOnly, async (req, res) => {
    res.status(201).json(await devices.createPairingCode(req.auth.user));
  });

  router.post('/:id/revoke', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    await devices.revoke(req.auth.user, id);
    res.json({ ok: true });
  });

  return router;
}

module.exports = { deviceRoutes };
