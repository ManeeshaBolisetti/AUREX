const express = require('express');
const { z } = require('zod');
const { parseOrThrow, passwordSchema } = require('../auth/schemas');
const { publicUser } = require('../auth/authService');

const loginSchema = z.object({
  username: z.string({ error: 'Enter your username.' }).trim().min(1, { error: 'Enter your username.' }).max(100),
  password: z.string({ error: 'Enter your password.' }).min(1, { error: 'Enter your password.' }).max(1000),
});

function authRoutes({ auth, devices, config, middleware }) {
  const router = express.Router();
  const loginEvenIfPasswordMustChange = middleware.requireLogin({ allowPasswordChange: true });

  router.post('/login', async (req, res) => {
    const input = parseOrThrow(loginSchema, req.body || {});
    // The phone app says it is a phone; anything else is treated as a computer browser.
    const client = req.headers['x-client'] === 'mobile' ? 'mobile' : 'computer';
    const result = await auth.login({ ...input, client, ip: req.ip, userAgent: req.headers['user-agent'] });
    const device = await devices.verifyKey(req.headers['x-device-key'], { ip: req.ip });
    res.json({ ...result, computerApproved: Boolean(device) });
  });

  router.post('/logout', loginEvenIfPasswordMustChange, async (req, res) => {
    await auth.logout(req.auth);
    res.json({ ok: true });
  });

  router.get('/me', loginEvenIfPasswordMustChange, (req, res) => {
    res.json({
      user: publicUser(req.auth.user),
      expiresAt: req.auth.session.idle_expires_at,
      computerApproved: Boolean(req.auth.device),
      computerName: req.auth.device ? req.auth.device.name : null,
    });
  });

  router.post('/change-password', loginEvenIfPasswordMustChange, async (req, res) => {
    const schema = z.object({ currentPassword: z.string().min(1, { error: 'Enter your current password.' }).max(1000), newPassword: passwordSchema(config) });
    const input = parseOrThrow(schema, req.body || {});
    await auth.changeOwnPassword(req.auth, input, { ip: req.ip });
    res.json({ ok: true });
  });

  return router;
}

module.exports = { authRoutes };
