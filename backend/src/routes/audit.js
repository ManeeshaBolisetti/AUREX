const express = require('express');
const { z } = require('zod');
const { parseOrThrow, dateTextSchema } = require('../auth/schemas');

const dateText = dateTextSchema;
const listQuery = z.object({
  from: dateText.optional(),
  to: dateText.optional(),
  module: z.string().trim().min(1).max(40).optional(),
  action: z.string().trim().min(1).max(60).optional(),
  userId: z.uuid().optional(),
  search: z.string().trim().min(1).max(60).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

// The audit history is read-only and computer-only: it shows who changed what, including staff
// names and money changes.
function auditRoutes({ audit, middleware }) {
  const router = express.Router();
  const computerOnly = [middleware.requireLogin(), middleware.requireApprovedComputer];

  router.get('/', computerOnly, async (req, res) => {
    res.json(await audit.list(parseOrThrow(listQuery, req.query)));
  });

  router.get('/choices', computerOnly, async (req, res) => {
    res.json(await audit.choices());
  });

  return router;
}

module.exports = { auditRoutes, auditFilterSchema: listQuery };
