const express = require('express');
const { z } = require('zod');
const { parseOrThrow, dateTextSchema } = require('../auth/schemas');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('../services/audit');
const { renderXlsx, renderPdf } = require('../services/reportExport');

const key = z.uuid({ error: 'The request code must be a UUID.' });
const dateText = dateTextSchema;
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });
const version = z.number({ error: 'Send the version you were looking at.' }).int().min(1);

const expenseSchema = z.object({
  idempotencyKey: key,
  date: dateText.optional(),
  categoryId: z.uuid({ error: 'Choose a category.' }),
  description: z.string({ error: 'Enter what the money was spent on.' }).trim().min(1, { error: 'Enter what the money was spent on.' }).max(120, { error: 'The description is too long (120 characters at most).' }),
  amountPaise: z.number({ error: 'Enter the amount in whole paise.' }).int({ error: 'Enter the amount in whole paise.' }).min(1, { error: 'The amount must be more than zero.' }).max(100_000_000_000, { error: 'That amount is too large.' }),
  method: z.enum(['cash', 'upi', 'bank_transfer', 'other'], { error: 'Choose how it was paid.' }),
  notes: z.string().trim().max(200, { error: 'The notes are too long (200 characters at most).' }).optional(),
});
const cancelSchema = z.object({ expectedVersion: version, reason: z.string({ error: 'Enter a reason for cancelling the expense.' }).trim().min(1, { error: 'Enter a reason for cancelling the expense.' }).max(150, { error: 'The reason is too long (150 characters at most).' }) });
const categorySchema = z.object({ name: z.string({ error: 'Enter the category name.' }).trim().min(1, { error: 'Enter the category name.' }).max(40, { error: 'The name is too long (40 characters at most).' }) });
const categoryUpdateSchema = z.object({ expectedVersion: version, isActive: z.boolean({ error: 'Say whether the category is in use.' }) });
const listQuery = z.object({
  from: dateText.optional(), to: dateText.optional(), categoryId: z.uuid().optional(),
  includeCancelled: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(300).optional(),
});
const categoryQuery = z.object({ includeInactive: z.enum(['true', 'false']).optional() });

// Expenses are money records, so everything here is computer-only, like payments.
function expenseRoutes({ expenses, middleware }) {
  const router = express.Router();
  const computerOnly = [middleware.requireLogin(), middleware.requireApprovedComputer];

  router.get('/', computerOnly, async (req, res) => {
    const { includeCancelled, ...rest } = parseOrThrow(listQuery, req.query);
    res.json(await expenses.list({ ...rest, includeCancelled: includeCancelled === 'true' }));
  });

  router.post('/', computerOnly, async (req, res) => {
    const result = await expenses.create(req.auth.user, parseOrThrow(expenseSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/categories', computerOnly, async (req, res) => {
    const { includeInactive } = parseOrThrow(categoryQuery, req.query);
    res.json({ categories: await expenses.listCategories({ includeInactive: includeInactive === 'true' }) });
  });

  router.post('/categories', computerOnly, async (req, res) => {
    res.status(201).json({ category: await expenses.createCategory(req.auth.user, parseOrThrow(categorySchema, req.body || {})) });
  });

  router.patch('/categories/:id', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json({ category: await expenses.setCategoryActive(req.auth.user, id, parseOrThrow(categoryUpdateSchema, req.body || {})) });
  });

  router.post('/:id/cancel', computerOnly, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await expenses.cancel(req.auth.user, id, parseOrThrow(cancelSchema, req.body || {})));
  });

  return router;
}

const periodQuery = z.object({ from: dateText.optional(), to: dateText.optional() });
const tableQuery = z.object({
  from: dateText.optional(),
  to: dateText.optional(),
  group: z.enum(['detail', 'day', 'month', 'year']).optional(),
  module: z.string().trim().min(1).max(40).optional(),
  action: z.string().trim().min(1).max(60).optional(),
  userId: z.uuid().optional(),
  search: z.string().trim().min(1).max(60).optional(),
});
const tableParams = z.object({ key: z.string().regex(/^[a-z-]{1,30}$/), format: z.enum(['xlsx', 'pdf']).optional() });

// Profit figures are private business data: computer-only as well. Every report is a table built
// once by the report service; the screen, the PDF and the Excel file all come from that table.
function reportRoutes({ reports, tables, db, middleware }) {
  const router = express.Router();
  const computerOnly = [middleware.requireLogin(), middleware.requireApprovedComputer];

  router.get('/profit-loss', computerOnly, async (req, res) => {
    res.json(await reports.profitAndLoss(parseOrThrow(periodQuery, req.query)));
  });

  router.get('/table/:key', computerOnly, async (req, res) => {
    const { key } = parseOrThrow(tableParams, req.params);
    res.json(await tables.build(key, parseOrThrow(tableQuery, req.query)));
  });

  router.get('/table/:key/:format', computerOnly, async (req, res) => {
    const { key, format } = parseOrThrow(tableParams, req.params);
    if (!format) throw new HttpError(404, 'Not found');
    const params = parseOrThrow(tableQuery, req.query);
    const table = await tables.build(key, params);
    const shop = await db('settings').where({ key: 'shop_name' }).first();
    const options = { shopName: shop ? shop.value : 'AUREX' };

    const file = format === 'xlsx' ? await renderXlsx(table, options) : await renderPdf(table, options);
    // Taking business data out of the system is recorded, like any other important action.
    await db.transaction((trx) => writeAudit(trx, {
      branchId: req.auth.user.branch_id, user: req.auth.user, action: 'report_exported', module: 'reports', next: { report: key, format, rows: table.rows.length, ...params },
    }));
    res.set('Content-Type', format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${key}.${format}"`);
    res.send(file);
  });

  return router;
}

module.exports = { expenseRoutes, reportRoutes };
