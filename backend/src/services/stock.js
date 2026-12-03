const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { multiplyDivideRoundHalfUp } = require('../utils/money');
const { writeAudit } = require('./audit');
const { listMovements } = require('./movements');

// Safe stock changes for metal tracked only by weight ("pools": bulk metal, processed old metal),
// the stock history, reversals and the stock totals. Two problems are handled for every change:
//
//  1. A phone on a weak connection may send the same request twice. Each request carries an
//     "idempotency key" (a code made once, when the person presses the button). If the key was
//     already used, the earlier result is returned and nothing is changed a second time.
//  2. Two people may change the same stock at once. The request says which version of the stock
//     the person was looking at ("expectedVersion"). If someone else changed it meanwhile, the
//     request is refused (409) and the current numbers are returned, so nothing is overwritten.
//
// Cost of a pool: when metal is taken out, its cost leaves at the pool's average cost per gram
// (total cost / total weight), rounded once to the nearest paisa (half up). When the pool is
// emptied, all of its remaining cost leaves, so no rounding leftovers stay behind.
const AUDIT_ACTIONS = { adjust: 'stock_adjusted', add: 'stock_added', remove: 'stock_removed', return: 'stock_returned' };

function createStockService(db, { clock = () => new Date() } = {}) {
  const poolView = (row) => ({ id: row.id, name: row.name, weightMg: row.current_weight_mg, version: row.version });

  const poolQuery = (conn) => conn('stock_pools as sp')
    .join('metal_types as m', 'm.id', 'sp.metal_type_id')
    .join('purities as p', 'p.id', 'sp.purity_id')
    .select('sp.*', 'm.code as metal_code', 'm.name as metal_name', 'p.name as purity_name');

  const detailView = (row) => ({
    ...poolView(row),
    poolType: row.pool_type,
    metalCode: row.metal_code,
    metalName: row.metal_name,
    purity: row.purity_name,
    costPaise: row.total_cost_paise,
    averageCostPerGramPaise: row.current_weight_mg > 0 ? multiplyDivideRoundHalfUp(row.total_cost_paise, 1000, row.current_weight_mg) : 0,
    notes: row.notes || null,
    isActive: row.is_active === 1,
  });

  async function listPools() {
    const rows = await poolQuery(db).where('sp.is_active', 1).orderBy('sp.name');
    return rows.map(detailView);
  }

  async function getPool(id) {
    const row = await poolQuery(db).where('sp.id', id).first();
    if (!row) throw new HttpError(404, 'That stock pool was not found.');
    return { pool: detailView(row), movements: await listMovements(db, { poolId: id, limit: 200 }) };
  }

  // The one place where pooled stock changes. "signedWeightMg" is positive to add metal and
  // negative to take metal out. "addedCostPaise" is the cost that comes with added metal.
  async function changePool(actor, poolId, { movementType, signedWeightMg, addedCostPaise = 0, idempotencyKey, expectedVersion, reason }) {
    return db.transaction(async (trx) => {
      const earlier = await trx('stock_movements').where({ branch_id: actor.branch_id, idempotency_key: idempotencyKey }).first();
      const pool = await trx('stock_pools').where({ id: poolId }).first();
      if (!pool) throw new HttpError(404, 'That stock pool was not found.');

      if (earlier) {
        const sameRequest = earlier.stock_pool_id === poolId && earlier.weight_change_mg === signedWeightMg
          && earlier.created_by === actor.id && earlier.movement_type === movementType;
        if (!sameRequest) {
          throw new HttpError(409, 'That request code was already used for a different change.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        // A repeat of a change that already happened: show the earlier result, change nothing.
        return { replayed: true, movementId: earlier.id, pool: poolView(pool) };
      }

      if (pool.version !== expectedVersion) {
        throw new HttpError(409, 'Someone else changed this stock. Check the current weight and try again.', { code: 'STOCK_CHANGED', current: poolView(pool) });
      }
      const newWeight = pool.current_weight_mg + signedWeightMg;
      if (newWeight < 0) {
        throw new HttpError(400, 'There is not enough stock for that change.', { code: 'NOT_ENOUGH_STOCK', current: poolView(pool) });
      }
      const costChange = signedWeightMg > 0
        ? addedCostPaise
        : -(newWeight === 0 ? pool.total_cost_paise : multiplyDivideRoundHalfUp(pool.total_cost_paise, -signedWeightMg, pool.current_weight_mg));
      const newCost = pool.total_cost_paise + costChange;

      const now = clock().toISOString();
      const changed = await trx('stock_pools').where({ id: poolId, version: expectedVersion }).update({
        current_weight_mg: newWeight, total_cost_paise: newCost, updated_at: now, version: expectedVersion + 1,
      });
      if (changed !== 1) throw new HttpError(409, 'Someone else changed this stock. Try again.', { code: 'STOCK_CHANGED' });

      const movementId = randomUUID();
      await trx('stock_movements').insert({
        id: movementId,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: idempotencyKey,
        stock_pool_id: poolId,
        movement_type: movementType,
        weight_change_mg: signedWeightMg,
        cost_change_paise: costChange,
        reason,
      });
      await writeAudit(trx, {
        branchId: actor.branch_id,
        user: actor,
        action: AUDIT_ACTIONS[movementType],
        module: 'stock',
        recordId: movementId,
        previous: { poolId, weightMg: pool.current_weight_mg, version: pool.version },
        next: { poolId, weightMg: newWeight, version: expectedVersion + 1, changeMg: signedWeightMg, costChangePaise: costChange, reason },
      });
      return { replayed: false, movementId, pool: { ...poolView(pool), weightMg: newWeight, version: expectedVersion + 1 } };
    });
  }

  // Adds or removes weight (a negative number removes) from a pooled stock, and records it.
  function adjustPool(actor, poolId, { idempotencyKey, expectedVersion, weightChangeMg, reason }) {
    return changePool(actor, poolId, { movementType: 'adjust', signedWeightMg: weightChangeMg, idempotencyKey, expectedVersion, reason });
  }

  // add / return put metal in (with its cost); remove takes metal out; "weightMg" is always positive.
  function moveInPool(actor, poolId, { type, weightMg, costPaise = 0, idempotencyKey, expectedVersion, reason }) {
    const into = type === 'add' || type === 'return';
    return changePool(actor, poolId, {
      movementType: type,
      signedWeightMg: into ? weightMg : -weightMg,
      addedCostPaise: into ? costPaise : 0,
      idempotencyKey,
      expectedVersion,
      reason,
    });
  }

  // Creates an empty pool of weighed metal.
  async function createPool(actor, { name, metalCode, purity, poolType = 'bulk', notes }) {
    const found = await db('purities')
      .join('metal_types', 'metal_types.id', 'purities.metal_type_id')
      .where({ 'metal_types.code': String(metalCode).toUpperCase(), 'purities.name': purity })
      .select('purities.id as purity_id', 'metal_types.id as metal_type_id')
      .first();
    if (!found) throw new HttpError(404, `There is no ${metalCode} purity called "${purity}".`);
    if (await db('stock_pools').where({ branch_id: actor.branch_id, name }).first()) {
      throw new HttpError(409, `A stock pool called "${name}" already exists.`);
    }

    const id = randomUUID();
    await db.transaction(async (trx) => {
      await trx('stock_pools').insert({
        id, branch_id: actor.branch_id, created_by: actor.id, pool_type: poolType, name, notes: notes || null,
        metal_type_id: found.metal_type_id, purity_id: found.purity_id, current_weight_mg: 0, total_cost_paise: 0,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'stock_pool_created', module: 'stock', recordId: id, next: { name, metalCode, purity, poolType } });
    });
    return { id };
  }

  // Cancels an earlier stock change by adding an opposite one. The original row stays in the
  // history. "internal" is used by invoice cancellation, which is allowed to cancel the stock
  // changes its own invoice made. Runs inside the caller's transaction.
  async function reverseInTransaction(trx, actor, original, { idempotencyKey, expectedVersion, reason, internal = false }) {
    if (original.movement_type === 'reversal') throw new HttpError(400, 'A reversal cannot be reversed. Make a new stock change instead.');
    if (original.reference_type === 'invoice' && !internal) throw new HttpError(400, 'This change came from an invoice. Cancel the invoice instead.');
    if (await trx('stock_movements').where({ reverses_movement_id: original.id }).first()) {
      throw new HttpError(409, 'That change was already reversed.', { code: 'ALREADY_REVERSED' });
    }

    const now = clock().toISOString();
    if (original.item_id) {
      const row = await trx('items').where({ id: original.item_id }).first();
      if (expectedVersion !== undefined && row.version !== expectedVersion) {
        throw new HttpError(409, 'Someone else changed this item. Check it and try again.', { code: 'ITEM_CHANGED' });
      }
      const rules = {
        add: ['available', 'removed', 'Only an item that is still in stock can have its adding reversed.'],
        remove: ['removed', 'available', 'The removed item is no longer removed.'],
        sell: ['sold', 'available', 'The item is no longer sold.'],
        return: ['available', 'sold', 'The returned item is no longer in stock.'],
      };
      const rule = rules[original.movement_type];
      if (!rule) throw new HttpError(400, 'A weight or cost correction cannot be reversed. Adjust the item again with the right values.');
      if (row.status !== rule[0]) throw new HttpError(409, rule[2], { code: 'ITEM_STATUS', status: row.status });
      const updated = await trx('items').where({ id: row.id, version: row.version }).update({ status: rule[1], updated_at: now, version: row.version + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this item. Try again.', { code: 'ITEM_CHANGED' });
    } else {
      const pool = await trx('stock_pools').where({ id: original.stock_pool_id }).first();
      if (expectedVersion !== undefined && pool.version !== expectedVersion) {
        throw new HttpError(409, 'Someone else changed this stock. Check the current weight and try again.', { code: 'STOCK_CHANGED', current: poolView(pool) });
      }
      const newWeight = pool.current_weight_mg - original.weight_change_mg;
      const newCost = pool.total_cost_paise - original.cost_change_paise;
      if (newWeight < 0 || newCost < 0) throw new HttpError(400, 'There is not enough stock left to reverse that change.', { code: 'NOT_ENOUGH_STOCK', current: poolView(pool) });
      const updated = await trx('stock_pools').where({ id: pool.id, version: pool.version }).update({ current_weight_mg: newWeight, total_cost_paise: newCost, updated_at: now, version: pool.version + 1 });
      if (updated !== 1) throw new HttpError(409, 'Someone else changed this stock. Try again.', { code: 'STOCK_CHANGED' });
    }

    const reversalId = randomUUID();
    await trx('stock_movements').insert({
      id: reversalId,
      branch_id: actor.branch_id,
      created_by: actor.id,
      idempotency_key: idempotencyKey || null,
      item_id: original.item_id,
      stock_pool_id: original.stock_pool_id,
      movement_type: 'reversal',
      weight_change_mg: -original.weight_change_mg,
      cost_change_paise: -original.cost_change_paise,
      reason,
      reference_type: original.reference_type,
      reference_id: original.reference_id,
      reverses_movement_id: original.id,
    });
    await writeAudit(trx, {
      branchId: actor.branch_id, user: actor, action: 'stock_reversed', module: 'stock', recordId: reversalId,
      previous: { movementId: original.id, type: original.movement_type, weightChangeMg: original.weight_change_mg, costChangePaise: original.cost_change_paise },
      next: { reason },
    });
    return reversalId;
  }

  async function reverseMovement(actor, movementId, { idempotencyKey, expectedVersion, reason }) {
    return db.transaction(async (trx) => {
      const original = await trx('stock_movements').where({ id: movementId }).first();
      if (!original) throw new HttpError(404, 'That stock change was not found.');
      const earlier = await trx('stock_movements').where({ branch_id: actor.branch_id, idempotency_key: idempotencyKey }).first();
      if (earlier) {
        if (earlier.reverses_movement_id !== movementId || earlier.created_by !== actor.id) {
          throw new HttpError(409, 'That request code was already used for a different change.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        return { replayed: true, reversalId: earlier.id };
      }
      const reversalId = await reverseInTransaction(trx, actor, original, { idempotencyKey, expectedVersion, reason });
      return { replayed: false, reversalId };
    });
  }

  async function movements(filters) {
    return listMovements(db, filters);
  }

  // Totals of what is in stock now, by metal and purity: counted pieces and weighed pools.
  async function summary() {
    const itemRows = await db('items as i')
      .join('metal_types as m', 'm.id', 'i.metal_type_id')
      .join('purities as p', 'p.id', 'i.purity_id')
      .where('i.status', 'available')
      .groupBy('m.code', 'm.name', 'p.name', 'p.fineness_per_thousand')
      .orderBy([{ column: 'm.code' }, { column: 'p.fineness_per_thousand', order: 'desc' }])
      .select('m.code as metal_code', 'm.name as metal_name', 'p.name as purity_name')
      .count({ pieces: '*' })
      .sum({ weight: 'i.net_weight_mg', cost: 'i.purchase_cost_paise' });
    const poolRows = await db('stock_pools as sp')
      .join('metal_types as m', 'm.id', 'sp.metal_type_id')
      .join('purities as p', 'p.id', 'sp.purity_id')
      .where('sp.is_active', 1)
      .groupBy('m.code', 'm.name', 'p.name', 'p.fineness_per_thousand')
      .orderBy([{ column: 'm.code' }, { column: 'p.fineness_per_thousand', order: 'desc' }])
      .select('m.code as metal_code', 'm.name as metal_name', 'p.name as purity_name')
      .sum({ weight: 'sp.current_weight_mg', cost: 'sp.total_cost_paise' });
    return {
      items: itemRows.map((row) => ({ metalCode: row.metal_code, metalName: row.metal_name, purity: row.purity_name, pieces: row.pieces, netWeightMg: row.weight, costPaise: row.cost })),
      pools: poolRows.map((row) => ({ metalCode: row.metal_code, metalName: row.metal_name, purity: row.purity_name, weightMg: row.weight, costPaise: row.cost })),
    };
  }

  // Takes weighed metal out of a pool for an invoice. Runs inside the invoice's transaction. The
  // cost that leaves is the pool's average cost (see the note at the top of this file).
  async function sellFromPoolInTransaction(trx, actor, poolId, weightMg, { invoiceId, reason }) {
    const pool = await trx('stock_pools').where({ id: poolId }).first();
    if (!pool) throw new HttpError(404, 'That stock pool was not found.');
    const newWeight = pool.current_weight_mg - weightMg;
    if (newWeight < 0) throw new HttpError(409, `${pool.name} does not have enough metal.`, { code: 'NOT_ENOUGH_STOCK', current: poolView(pool) });
    const costOut = newWeight === 0 ? pool.total_cost_paise : multiplyDivideRoundHalfUp(pool.total_cost_paise, weightMg, pool.current_weight_mg);
    const changed = await trx('stock_pools').where({ id: poolId, version: pool.version }).update({
      current_weight_mg: newWeight, total_cost_paise: pool.total_cost_paise - costOut, updated_at: clock().toISOString(), version: pool.version + 1,
    });
    if (changed !== 1) throw new HttpError(409, `${pool.name} was changed by someone else. Try again.`, { code: 'STOCK_CHANGED' });
    const movementId = randomUUID();
    await trx('stock_movements').insert({
      id: movementId,
      branch_id: actor.branch_id,
      created_by: actor.id,
      stock_pool_id: poolId,
      movement_type: 'sell',
      weight_change_mg: -weightMg,
      cost_change_paise: -costOut,
      reason,
      reference_type: 'invoice',
      reference_id: invoiceId,
    });
    await writeAudit(trx, {
      branchId: actor.branch_id, user: actor, action: 'stock_sold', module: 'stock', recordId: movementId,
      previous: { poolId, weightMg: pool.current_weight_mg, version: pool.version },
      next: { poolId, weightMg: newWeight, version: pool.version + 1, changeMg: -weightMg, costChangePaise: -costOut, invoiceId },
    });
    return { movementId, costPaise: costOut };
  }

  // Puts weighed metal into a pool as part of a bigger change (for example processed old gold).
  // Runs inside the caller's transaction. The pool must hold the same metal and purity.
  async function addToPoolInTransaction(trx, actor, poolId, weightMg, costPaise, { reason, referenceType, referenceId }) {
    const pool = await poolQuery(trx).where('sp.id', poolId).first();
    if (!pool || !pool.is_active) throw new HttpError(404, 'That stock pool was not found.');
    const changed = await trx('stock_pools').where({ id: poolId, version: pool.version }).update({
      current_weight_mg: pool.current_weight_mg + weightMg, total_cost_paise: pool.total_cost_paise + costPaise, updated_at: clock().toISOString(), version: pool.version + 1,
    });
    if (changed !== 1) throw new HttpError(409, `${pool.name} was changed by someone else. Try again.`, { code: 'STOCK_CHANGED' });
    const movementId = randomUUID();
    await trx('stock_movements').insert({
      id: movementId,
      branch_id: actor.branch_id,
      created_by: actor.id,
      stock_pool_id: poolId,
      movement_type: 'add',
      weight_change_mg: weightMg,
      cost_change_paise: costPaise,
      reason,
      reference_type: referenceType,
      reference_id: referenceId,
    });
    await writeAudit(trx, {
      branchId: actor.branch_id, user: actor, action: 'stock_added', module: 'stock', recordId: movementId,
      previous: { poolId, weightMg: pool.current_weight_mg, version: pool.version },
      next: { poolId, weightMg: pool.current_weight_mg + weightMg, version: pool.version + 1, changeMg: weightMg, costChangePaise: costPaise, reason },
    });
    return { movementId, pool: { id: pool.id, name: pool.name, metalCode: pool.metal_code, purity: pool.purity_name } };
  }

  return { listPools, getPool, adjustPool, moveInPool, createPool, reverseMovement, reverseInTransaction, sellFromPoolInTransaction, addToPoolInTransaction, movements, summary };
}

module.exports = { createStockService };
