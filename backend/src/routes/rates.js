const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');
const { latestRates, rateHistory, listPurities, addRate } = require('../services/rates');

const addSchema = z.object({
  idempotencyKey: z.uuid({ error: 'The request code must be a UUID.' }),
  metalCode: z.string({ error: 'Choose the metal.' }).trim().min(1, { error: 'Choose the metal.' }).max(20),
  purity: z.string({ error: 'Choose the purity.' }).trim().min(1, { error: 'Choose the purity.' }).max(20),
  ratePerGramPaise: z
    .number({ error: 'Enter the rate in whole paise.' })
    .int({ error: 'The rate must be a whole number of paise.' })
    .min(1, { error: 'The rate must be more than zero.' })
    .max(1_000_000_000, { error: 'That rate is too large.' }),
  effectiveDate: z.string({ error: 'Enter the date.' }).trim().optional(),
  notes: z.string().trim().max(200, { error: 'The note is too long (200 characters at most).' }).optional(),
});

const historySchema = z.object({
  metalCode: z.string().trim().max(20).optional(),
  purity: z.string().trim().max(20).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

// Metal rates. Any signed-in person may read them and enter a new one, on the computer or on the
// connected phone. Entering a rate is never queued offline. Rates are only ever added, never edited.
function rateRoutes({ db, middleware, clock }) {
  const router = express.Router();
  const login = middleware.requireLogin();

  router.get('/latest', login, async (req, res) => {
    res.json({ rates: await latestRates(db), fetchedAt: clock().toISOString() });
  });

  router.get('/purities', login, async (req, res) => {
    res.json({ purities: await listPurities(db) });
  });

  router.get('/history', login, async (req, res) => {
    const filters = parseOrThrow(historySchema, req.query);
    res.json({ rates: await rateHistory(db, filters) });
  });

  router.post('/', login, async (req, res) => {
    const input = parseOrThrow(addSchema, req.body || {});
    const result = await addRate(db, req.auth.user, input, { clock });
    res.status(result.replayed ? 200 : 201).json({ replayed: result.replayed, rate: result.rate });
  });

  return router;
}

module.exports = { rateRoutes };
