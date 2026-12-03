const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');
const { listMovements } = require('./movements');

const MAX_LIST = 500;
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const PHOTO_TYPES = {
  'image/jpeg': { ext: 'jpg', starts: [0xff, 0xd8, 0xff] },
  'image/png': { ext: 'png', starts: [0x89, 0x50, 0x4e, 0x47] },
};

// Individually tracked jewellery pieces. Every change to a piece is a stock movement (a row that
// is never edited), the piece itself carries the current status, and every change to the piece
// needs the version the person was looking at ("expectedVersion"), so two people changing the
// same piece at once are detected. A piece is never deleted: "removed" and "sold" are statuses.
function createItemService(db, { clock = () => new Date(), photoDir } = {}) {
  const itemQuery = (conn) => conn('items as i')
    .join('categories as c', 'c.id', 'i.category_id')
    .join('metal_types as m', 'm.id', 'i.metal_type_id')
    .join('purities as p', 'p.id', 'i.purity_id')
    .leftJoin('users as u', 'u.id', 'i.created_by')
    .select('i.*', 'c.name as category_name', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name', 'u.display_name as created_by_name');

  const view = (row) => ({
    id: row.id,
    code: row.item_code,
    barcode: row.barcode,
    name: row.name,
    categoryId: row.category_id,
    category: row.category_name,
    metalCode: row.metal_code,
    metalName: row.metal_name,
    purity: row.purity_name,
    grossWeightMg: row.gross_weight_mg,
    stoneWeightMg: row.stone_weight_mg,
    otherDeductionMg: row.other_deduction_mg,
    netWeightMg: row.net_weight_mg,
    purchaseCostPaise: row.purchase_cost_paise,
    purchaseDate: row.purchase_date,
    supplierId: row.supplier_id,
    status: row.status,
    notes: row.notes || null,
    hasPhoto: Boolean(row.photo_path),
    version: row.version,
    createdAt: row.created_at,
    createdBy: row.created_by_name || null,
  });

  const fetchItem = async (conn, id) => {
    const row = await itemQuery(conn).where('i.id', id).first();
    return row ? view(row) : null;
  };

  async function listCategories() {
    const rows = await db('categories').where({ is_active: 1 }).orderBy('name');
    return rows.map((row) => ({ id: row.id, name: row.name }));
  }

  async function createCategory(actor, name) {
    const clean = name.trim();
    const existing = await db('categories').whereRaw('lower(name) = lower(?)', [clean]).first();
    if (existing) throw new HttpError(409, `There is already a category called "${existing.name}".`);
    const id = randomUUID();
    await db.transaction(async (trx) => {
      await trx('categories').insert({ id, branch_id: actor.branch_id, created_by: actor.id, name: clean });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'category_created', module: 'stock', recordId: id, next: { name: clean } });
    });
    return { id, name: clean };
  }

  async function listItems({ search, status, metalCode, purity, categoryId, limit = 100 } = {}) {
    const query = itemQuery(db);
    if (status) query.where('i.status', status);
    if (metalCode) query.where('m.code', String(metalCode).toUpperCase());
    if (purity) query.where('p.name', purity);
    if (categoryId) query.where('i.category_id', categoryId);
    if (search) {
      const like = `%${search.replace(/[%_\\]/g, (char) => `\\${char}`)}%`;
      query.where((builder) => builder.whereRaw("i.name like ? escape '\\'", [like]).orWhereRaw("i.item_code like ? escape '\\'", [like]));
    }
    const rows = await query.orderBy('i.created_at', 'desc').orderByRaw('i.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_LIST));
    return rows.map(view);
  }

  async function getItem(id) {
    const item = await fetchItem(db, id);
    if (!item) throw new HttpError(404, 'That item was not found.');
    return { item, movements: await listMovements(db, { itemId: id, limit: 200 }) };
  }

  // Finds an item from a typed or scanned code (the item code and the barcode are the same text).
  async function findByCode(code) {
    const row = await itemQuery(db).where((builder) => builder.where('i.item_code', code.trim().toUpperCase()).orWhere('i.barcode', code.trim().toUpperCase())).first();
    if (!row) throw new HttpError(404, `No item has the code "${code.trim()}".`);
    return view(row);
  }

  // GLD-000001, GLD-000002 ... counted per metal. Removed and sold items keep their numbers.
  async function nextItemCode(trx, branchId, metalCode) {
    const prefix = metalCode === 'GOLD' ? 'GLD' : metalCode === 'SILVER' ? 'SLV' : metalCode.slice(0, 3);
    const row = await trx('items')
      .where('branch_id', branchId)
      .whereRaw('item_code like ?', [`${prefix}-%`])
      .select(trx.raw('max(cast(substr(item_code, ?) as integer)) as n', [prefix.length + 2]))
      .first();
    return `${prefix}-${String(((row && row.n) || 0) + 1).padStart(6, '0')}`;
  }

  const netWeightOf = (gross, stone, other) => gross - stone - other;
  function checkWeights(gross, stone, other) {
    const net = netWeightOf(gross, stone, other);
    if (net < 1) throw new HttpError(400, 'The net metal weight must be more than zero (gross weight minus stone weight and other deductions).');
    return net;
  }

  async function createItem(actor, input) {
    const net = checkWeights(input.grossWeightMg, input.stoneWeightMg, input.otherDeductionMg);
    const found = await db('purities')
      .join('metal_types', 'metal_types.id', 'purities.metal_type_id')
      .where({ 'metal_types.code': input.metalCode.toUpperCase(), 'purities.name': input.purity, 'purities.is_active': 1 })
      .select('purities.id as purity_id', 'metal_types.id as metal_type_id', 'metal_types.code as metal_code')
      .first();
    if (!found) throw new HttpError(404, `There is no ${input.metalCode} purity called "${input.purity}".`);
    const category = await db('categories').where({ id: input.categoryId, is_active: 1 }).first();
    if (!category) throw new HttpError(404, 'That category was not found.');
    if (input.supplierId && !(await db('suppliers').where({ id: input.supplierId }).first())) throw new HttpError(404, 'That supplier was not found.');

    return db.transaction(async (trx) => {
      const earlier = await trx('items').where({ branch_id: actor.branch_id, idempotency_key: input.idempotencyKey }).first();
      if (earlier) {
        const sameRequest = earlier.created_by === actor.id && earlier.name === input.name && earlier.gross_weight_mg === input.grossWeightMg
          && earlier.stone_weight_mg === input.stoneWeightMg && earlier.purchase_cost_paise === input.purchaseCostPaise;
        if (!sameRequest) throw new HttpError(409, 'That request code was already used for a different item.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        return { replayed: true, item: await fetchItem(trx, earlier.id) };
      }

      const id = randomUUID();
      const code = await nextItemCode(trx, actor.branch_id, found.metal_code);
      await trx('items').insert({
        id,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: input.idempotencyKey,
        item_code: code,
        barcode: code,
        name: input.name,
        category_id: input.categoryId,
        metal_type_id: found.metal_type_id,
        purity_id: found.purity_id,
        gross_weight_mg: input.grossWeightMg,
        stone_weight_mg: input.stoneWeightMg,
        other_deduction_mg: input.otherDeductionMg,
        net_weight_mg: net,
        purchase_cost_paise: input.purchaseCostPaise,
        purchase_date: input.purchaseDate || null,
        supplier_id: input.supplierId || null,
        notes: input.notes || null,
      });
      const movementId = randomUUID();
      await trx('stock_movements').insert({
        id: movementId,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: input.idempotencyKey,
        item_id: id,
        movement_type: 'add',
        weight_change_mg: net,
        cost_change_paise: input.purchaseCostPaise,
        reason: 'New item added',
        reference_type: 'item',
        reference_id: id,
      });
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: 'item_created', module: 'stock', recordId: id,
        next: { code, name: input.name, metal: found.metal_code, purity: input.purity, netWeightMg: net, purchaseCostPaise: input.purchaseCostPaise },
      });
      return { replayed: false, item: await fetchItem(trx, id) };
    });
  }

  // Changes the descriptive details only (never weights or cost: those are stock adjustments).
  async function updateDetails(actor, id, { expectedVersion, name, categoryId, notes, purchaseDate, supplierId }) {
    return db.transaction(async (trx) => {
      const row = await trx('items').where({ id }).first();
      if (!row) throw new HttpError(404, 'That item was not found.');
      if (row.version !== expectedVersion) throw new HttpError(409, 'Someone else changed this item. Check it and try again.', { code: 'ITEM_CHANGED', current: await fetchItem(trx, id) });
      if (categoryId && !(await trx('categories').where({ id: categoryId, is_active: 1 }).first())) throw new HttpError(404, 'That category was not found.');
      if (supplierId && !(await trx('suppliers').where({ id: supplierId }).first())) throw new HttpError(404, 'That supplier was not found.');

      const changes = {};
      if (name !== undefined) changes.name = name;
      if (categoryId !== undefined) changes.category_id = categoryId;
      if (notes !== undefined) changes.notes = notes || null;
      if (purchaseDate !== undefined) changes.purchase_date = purchaseDate || null;
      if (supplierId !== undefined) changes.supplier_id = supplierId || null;
      if (Object.keys(changes).length === 0) throw new HttpError(400, 'Nothing was changed.');

      const updated = await trx('items').where({ id, version: expectedVersion }).update({ ...changes, updated_at: clock().toISOString(), version: expectedVersion + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this item. Try again.', { code: 'ITEM_CHANGED' });
      const previous = {};
      for (const key of Object.keys(changes)) previous[key] = row[key];
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'item_updated', module: 'stock', recordId: id, previous, next: changes });
      return { item: await fetchItem(trx, id) };
    });
  }

  // The shared steps of every stock change to one piece: a repeat returns the earlier result, an
  // out-of-date version is refused, and the item, its movement and the audit row are saved together.
  async function moveItem(actor, itemId, { idempotencyKey, expectedVersion, type, reason }, plan) {
    return db.transaction(async (trx) => {
      const earlier = await trx('stock_movements').where({ branch_id: actor.branch_id, idempotency_key: idempotencyKey }).first();
      const row = await trx('items').where({ id: itemId }).first();
      if (!row) throw new HttpError(404, 'That item was not found.');
      if (earlier) {
        const sameRequest = earlier.item_id === itemId && earlier.movement_type === type && earlier.created_by === actor.id;
        if (!sameRequest) throw new HttpError(409, 'That request code was already used for a different change.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        return { replayed: true, movementId: earlier.id, item: await fetchItem(trx, itemId) };
      }
      if (row.version !== expectedVersion) throw new HttpError(409, 'Someone else changed this item. Check it and try again.', { code: 'ITEM_CHANGED', current: await fetchItem(trx, itemId) });

      const change = plan(row);
      const updated = await trx('items').where({ id: itemId, version: expectedVersion }).update({ ...change.update, updated_at: clock().toISOString(), version: expectedVersion + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this item. Try again.', { code: 'ITEM_CHANGED' });

      const movementId = randomUUID();
      await trx('stock_movements').insert({
        id: movementId,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: idempotencyKey,
        item_id: itemId,
        movement_type: type,
        weight_change_mg: change.weightChangeMg,
        cost_change_paise: change.costChangePaise,
        reason,
        reference_type: 'item',
        reference_id: itemId,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: `item_${type}`, module: 'stock', recordId: movementId, previous: change.previous, next: { ...change.next, reason } });
      return { replayed: false, movementId, item: await fetchItem(trx, itemId) };
    });
  }

  const requireStatus = (row, status, message) => {
    if (row.status !== status) throw new HttpError(409, message, { code: 'ITEM_STATUS', status: row.status });
  };

  // Takes a piece out of stock without a sale (damaged, lost, melted...).
  const removeItem = (actor, id, input) => moveItem(actor, id, { ...input, type: 'remove' }, (row) => {
    requireStatus(row, 'available', 'Only an available item can be removed.');
    return {
      update: { status: 'removed' },
      weightChangeMg: -row.net_weight_mg,
      costChangePaise: -row.purchase_cost_paise,
      previous: { status: row.status },
      next: { status: 'removed', itemCode: row.item_code },
    };
  });

  // Puts a sold piece back into stock (the customer returned it).
  const returnItem = (actor, id, input) => moveItem(actor, id, { ...input, type: 'return' }, (row) => {
    requireStatus(row, 'sold', 'Only a sold item can be returned.');
    return {
      update: { status: 'available' },
      weightChangeMg: row.net_weight_mg,
      costChangePaise: row.purchase_cost_paise,
      previous: { status: row.status },
      next: { status: 'available', itemCode: row.item_code },
    };
  });

  // Corrects the weights or the cost of an available piece. The movement records the difference.
  const adjustItem = (actor, id, input) => moveItem(actor, id, { ...input, type: 'adjust' }, (row) => {
    requireStatus(row, 'available', 'Only an available item can be adjusted.');
    const gross = input.grossWeightMg ?? row.gross_weight_mg;
    const stone = input.stoneWeightMg ?? row.stone_weight_mg;
    const other = input.otherDeductionMg ?? row.other_deduction_mg;
    const cost = input.purchaseCostPaise ?? row.purchase_cost_paise;
    const net = checkWeights(gross, stone, other);
    if (gross === row.gross_weight_mg && stone === row.stone_weight_mg && other === row.other_deduction_mg && cost === row.purchase_cost_paise) {
      throw new HttpError(400, 'Nothing was changed.');
    }
    return {
      update: { gross_weight_mg: gross, stone_weight_mg: stone, other_deduction_mg: other, net_weight_mg: net, purchase_cost_paise: cost },
      weightChangeMg: net - row.net_weight_mg,
      costChangePaise: cost - row.purchase_cost_paise,
      previous: { grossWeightMg: row.gross_weight_mg, stoneWeightMg: row.stone_weight_mg, otherDeductionMg: row.other_deduction_mg, purchaseCostPaise: row.purchase_cost_paise },
      next: { itemCode: row.item_code, grossWeightMg: gross, stoneWeightMg: stone, otherDeductionMg: other, purchaseCostPaise: cost },
    };
  });

  function photoFile(name) {
    if (!photoDir) throw new HttpError(503, 'Photos are not set up on this server.');
    return path.join(photoDir, name);
  }

  // Saves the photo of a piece (replacing an earlier one). The picture itself is a file in the
  // photo folder, named after the item; the item row remembers the file name.
  async function setPhoto(actor, id, { expectedVersion, contentType, dataBase64 }) {
    const type = PHOTO_TYPES[contentType];
    if (!type) throw new HttpError(400, 'The photo must be a JPEG or PNG picture.');
    const bytes = Buffer.from(dataBase64, 'base64');
    if (bytes.length > MAX_PHOTO_BYTES) throw new HttpError(413, 'The photo is too large (4 MB at most).');
    if (!type.starts.every((value, index) => bytes[index] === value)) throw new HttpError(400, 'That file is not a real picture of the chosen type.');

    return db.transaction(async (trx) => {
      const row = await trx('items').where({ id }).first();
      if (!row) throw new HttpError(404, 'That item was not found.');
      if (row.version !== expectedVersion) throw new HttpError(409, 'Someone else changed this item. Check it and try again.', { code: 'ITEM_CHANGED', current: await fetchItem(trx, id) });

      const fileName = `${id}.${type.ext}`;
      fs.mkdirSync(photoDir, { recursive: true });
      fs.writeFileSync(photoFile(fileName), bytes);
      if (row.photo_path && row.photo_path !== fileName) fs.rmSync(photoFile(row.photo_path), { force: true });

      const updated = await trx('items').where({ id, version: expectedVersion }).update({ photo_path: fileName, updated_at: clock().toISOString(), version: expectedVersion + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this item. Try again.', { code: 'ITEM_CHANGED' });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'item_photo_set', module: 'stock', recordId: id, next: { itemCode: row.item_code, bytes: bytes.length } });
      return { item: await fetchItem(trx, id) };
    });
  }

  async function photoOf(id) {
    const row = await db('items').where({ id }).first();
    if (!row || !row.photo_path) throw new HttpError(404, 'This item has no photo.');
    const file = photoFile(row.photo_path);
    if (!fs.existsSync(file)) throw new HttpError(404, 'This item has no photo.');
    return { file, contentType: row.photo_path.endsWith('.png') ? 'image/png' : 'image/jpeg' };
  }

  // Marks a piece as sold by an invoice. Runs inside the invoice's own transaction, so the sale,
  // the stock movement and the invoice are saved together or not at all. Cancelling the invoice
  // reverses this movement.
  async function sellInTransaction(trx, actor, itemId, { invoiceId, reason }) {
    const row = await trx('items').where({ id: itemId }).first();
    if (!row || row.status !== 'available') {
      throw new HttpError(409, `${row ? row.item_code : 'That item'} is no longer available.`, { code: 'ITEM_NOT_AVAILABLE' });
    }
    const updated = await trx('items').where({ id: itemId, version: row.version }).update({ status: 'sold', updated_at: clock().toISOString(), version: row.version + 1 });
    if (updated !== 1) throw new HttpError(409, `${row.item_code} was changed by someone else. Try again.`, { code: 'ITEM_CHANGED' });
    const movementId = randomUUID();
    await trx('stock_movements').insert({
      id: movementId,
      branch_id: actor.branch_id,
      created_by: actor.id,
      item_id: itemId,
      movement_type: 'sell',
      weight_change_mg: -row.net_weight_mg,
      cost_change_paise: -row.purchase_cost_paise,
      reason,
      reference_type: 'invoice',
      reference_id: invoiceId,
    });
    await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'item_sold', module: 'stock', recordId: movementId, previous: { status: 'available' }, next: { status: 'sold', itemCode: row.item_code, invoiceId } });
    return { movementId, costPaise: row.purchase_cost_paise };
  }

  return { listCategories, createCategory, listItems, getItem, findByCode, createItem, updateDetails, removeItem, returnItem, adjustItem, setPhoto, photoOf, sellInTransaction };
}

module.exports = { createItemService };
