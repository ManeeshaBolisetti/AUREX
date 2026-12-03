const express = require('express');
const { z } = require('zod');
const { parseOrThrow } = require('../auth/schemas');

const key = z.uuid({ error: 'The request code must be a UUID.' });
const version = z.number({ error: 'Send the version you were looking at.' }).int().min(1);
const reason = z.string({ error: 'Enter a reason.' }).trim().min(1, { error: 'Enter a reason.' }).max(200);
const weight = (min) => z.number({ error: 'Weights are whole milligrams.' }).int({ error: 'Weights are whole milligrams.' }).min(min, { error: 'That weight is not allowed.' }).max(1_000_000_000, { error: 'That weight is too large.' });
const money = z.number({ error: 'Money is whole paise.' }).int({ error: 'Money is whole paise.' }).min(0, { error: 'That amount is not allowed.' }).max(100_000_000_000, { error: 'That amount is too large.' });
const dateText = z.string().trim().refine((text) => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text, { error: 'The date must look like 2026-11-27.' });
const notes = z.string().trim().max(500, { error: 'The notes are too long (500 characters at most).' });

const createSchema = z.object({
  idempotencyKey: key,
  name: z.string({ error: 'Enter the item name.' }).trim().min(1, { error: 'Enter the item name.' }).max(100),
  categoryId: z.uuid({ error: 'Choose a category.' }),
  metalCode: z.string({ error: 'Choose the metal.' }).trim().min(1).max(20),
  purity: z.string({ error: 'Choose the purity.' }).trim().min(1).max(20),
  grossWeightMg: weight(1),
  stoneWeightMg: weight(0).default(0),
  otherDeductionMg: weight(0).default(0),
  purchaseCostPaise: money,
  purchaseDate: dateText.optional(),
  supplierId: z.uuid().optional(),
  notes: notes.optional(),
});
const updateSchema = z.object({
  expectedVersion: version,
  name: z.string().trim().min(1, { error: 'Enter the item name.' }).max(100).optional(),
  categoryId: z.uuid({ error: 'Choose a category.' }).optional(),
  notes: notes.optional(),
  purchaseDate: dateText.nullable().optional(),
  supplierId: z.uuid().nullable().optional(),
});
const changeSchema = z.object({ idempotencyKey: key, expectedVersion: version, reason });
const adjustSchema = changeSchema.extend({
  grossWeightMg: weight(1).optional(),
  stoneWeightMg: weight(0).optional(),
  otherDeductionMg: weight(0).optional(),
  purchaseCostPaise: money.optional(),
});
const photoSchema = z.object({
  expectedVersion: version,
  contentType: z.enum(['image/jpeg', 'image/png'], { error: 'The photo must be a JPEG or PNG picture.' }),
  dataBase64: z.string({ error: 'Send the picture.' }).min(1, { error: 'Send the picture.' }),
});
const listQuery = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['available', 'sold', 'removed']).optional(),
  metalCode: z.string().trim().max(20).optional(),
  purity: z.string().trim().max(20).optional(),
  categoryId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
const idSchema = z.object({ id: z.uuid({ error: 'That is not a valid id.' }) });
const codeSchema = z.object({ code: z.string().trim().min(1).max(40) });
const categorySchema = z.object({ name: z.string({ error: 'Enter a name.' }).trim().min(1, { error: 'Enter a name.' }).max(40) });

// Pieces of jewellery (items) and their categories. Any signed-in person (computer or connected
// phone) may add and change stock; nothing here is queued offline. The photo upload carries the
// picture as text (base64) inside a JSON body, so it has its own, larger size limit.
const PHOTO_BODY_LIMIT = '6mb';

function itemRoutes({ items, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();

  router.get('/', login, async (req, res) => {
    res.json({ items: await items.listItems(parseOrThrow(listQuery, req.query)) });
  });

  router.post('/', login, async (req, res) => {
    const result = await items.createItem(req.auth.user, parseOrThrow(createSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/by-code/:code', login, async (req, res) => {
    const { code } = parseOrThrow(codeSchema, req.params);
    res.json({ item: await items.findByCode(code) });
  });

  router.get('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await items.getItem(id));
  });

  router.patch('/:id', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.json(await items.updateDetails(req.auth.user, id, parseOrThrow(updateSchema, req.body || {})));
  });

  for (const [name, handler] of [['remove', items.removeItem], ['return', items.returnItem]]) {
    router.post(`/:id/${name}`, login, async (req, res) => {
      const { id } = parseOrThrow(idSchema, req.params);
      const result = await handler(req.auth.user, id, parseOrThrow(changeSchema, req.body || {}));
      res.status(result.replayed ? 200 : 201).json(result);
    });
  }

  router.post('/:id/adjust', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const result = await items.adjustItem(req.auth.user, id, parseOrThrow(adjustSchema, req.body || {}));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.get('/:id/photo', login, async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    const photo = await items.photoOf(id);
    res.type(photo.contentType).sendFile(photo.file);
  });

  router.post('/:id/photo', login, express.json({ limit: PHOTO_BODY_LIMIT }), async (req, res) => {
    const { id } = parseOrThrow(idSchema, req.params);
    res.status(201).json(await items.setPhoto(req.auth.user, id, parseOrThrow(photoSchema, req.body || {})));
  });

  return router;
}

function categoryRoutes({ items, middleware }) {
  const router = express.Router();
  const login = middleware.requireLogin();

  router.get('/', login, async (req, res) => {
    res.json({ categories: await items.listCategories() });
  });

  router.post('/', login, async (req, res) => {
    const { name } = parseOrThrow(categorySchema, req.body || {});
    res.status(201).json({ category: await items.createCategory(req.auth.user, name) });
  });

  return router;
}

module.exports = { itemRoutes, categoryRoutes };
