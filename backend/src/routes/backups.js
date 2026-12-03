const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

// Backups. Starting a backup and reading the history are computer-only. Restoring is never done
// through the website: it replaces the whole database, so it is a server command (backup:restore).
function backupRoutes({ backups, middleware }) {
  const router = express.Router();
  const computerOnly = [middleware.requireLogin(), middleware.requireApprovedComputer];

  router.get('/', computerOnly, async (req, res) => {
    res.json(await backups.status());
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await backups.runBackup({ type: 'manual', actor: req.auth.user });
    res.status(result.status === 'completed' ? 201 : 500).json(result);
  });

  router.post('/:id/verify', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(z.object({ id: z.uuid({ error: 'That is not a valid id.' }) }), req.params);
    res.json(await backups.verifyStored(id, req.auth.user));
  });

  return router;
}

module.exports = { backupRoutes };
