const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');
const { createRateLimiter } = require('../middleware/rateLimit');

const messageSchema = z.object({
  message: z.string({ error: 'Type a question.' }).trim().min(1, { error: 'Type a question.' }).max(1000, { error: 'The question is too long (1000 characters at most).' }),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(2000) })).max(20).optional(),
});
const confirmSchema = z.object({ proposalId: z.uuid({ error: 'That is not a valid suggestion.' }) });

// The AI assistant. Anyone signed in may ask questions (computer or phone). The backend decides
// from the computer key whether this is an approved shop computer; only then does the assistant
// get the profit and "prepare" tools. Saving anything needs the separate Confirm request, which is
// computer-only.
function chatRoutes({ chat, llm, middleware, clock }) {
  const router = express.Router();
  const login = middleware.requireLogin();
  const limit = createRateLimiter({ max: 40, windowMs: 60 * 1000, clock, message: 'You are asking too fast. Wait a minute and try again.' });

  router.get('/status', login, async (req, res) => {
    res.json({ ...(await llm.status()), canPrepareActions: Boolean(req.auth.device) });
  });

  router.post('/message', login, limit, async (req, res) => {
    const input = parseOrThrow(messageSchema, req.body || {});
    const answer = await chat.message({ text: input.message, history: input.history || [] }, { user: req.auth.user, computer: Boolean(req.auth.device) });
    res.json(answer);
  });

  router.post('/confirm', login, middleware.requireApprovedComputer, limit, async (req, res) => {
    const { proposalId } = parseOrThrow(confirmSchema, req.body || {});
    res.json(await chat.confirm(proposalId, req.auth.user));
  });

  return router;
}

module.exports = { chatRoutes };
