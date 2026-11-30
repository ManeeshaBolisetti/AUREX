const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { writeAudit } = require('./audit');

// Safe stock changes. Two problems are handled here, and Phase 8 reuses the same pattern for
// every other stock change:
//
//  1. A phone on a weak connection may send the same request twice. Each request carries an
//     "idempotency key" (a code made once, when the person presses the button). If the key was
//     already used, the earlier result is returned and nothing is changed a second time.
//  2. Two people may change the same stock at once. The request says which version of the stock
//     the person was looking at ("expectedVersion"). If someone else changed it meanwhile, the
//     request is refused (409) and the current numbers are returned, so nothing is overwritten.
function createStockService(db, { clock = () => new Date() } = {}) {
  const poolView = (row) => ({ id: row.id, name: row.name, weightMg: row.current_weight_mg, version: row.version });

  async function listPools() {
    const rows = await db('stock_pools').where({ is_active: 1 }).orderBy('name');
    return rows.map(poolView);
  }

  // Adds or removes weight (a negative number removes) from a pooled stock, and records it.
  async function adjustPool(actor, poolId, { idempotencyKey, expectedVersion, weightChangeMg, reason }) {
    return db.transaction(async (trx) => {
      const earlier = await trx('stock_movements').where({ branch_id: actor.branch_id, idempotency_key: idempotencyKey }).first();
      const pool = await trx('stock_pools').where({ id: poolId }).first();
      if (!pool) throw new HttpError(404, 'That stock pool was not found.');

      if (earlier) {
        const sameRequest = earlier.stock_pool_id === poolId && earlier.weight_change_mg === weightChangeMg && earlier.created_by === actor.id;
        if (!sameRequest) {
          throw new HttpError(409, 'That request code was already used for a different change.', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        // A repeat of a change that already happened: show the earlier result, change nothing.
        return { replayed: true, movementId: earlier.id, pool: poolView(pool) };
      }

      if (pool.version !== expectedVersion) {
        throw new HttpError(409, 'Someone else changed this stock. Check the current weight and try again.', { code: 'STOCK_CHANGED', current: poolView(pool) });
      }
      const newWeight = pool.current_weight_mg + weightChangeMg;
      if (newWeight < 0) {
        throw new HttpError(400, 'There is not enough stock for that change.', { code: 'NOT_ENOUGH_STOCK', current: poolView(pool) });
      }

      const now = clock().toISOString();
      const changed = await trx('stock_pools').where({ id: poolId, version: expectedVersion }).update({
        current_weight_mg: newWeight, updated_at: now, version: expectedVersion + 1,
      });
      if (changed !== 1) throw new HttpError(409, 'Someone else changed this stock. Try again.', { code: 'STOCK_CHANGED' });

      const movementId = randomUUID();
      await trx('stock_movements').insert({
        id: movementId,
        branch_id: actor.branch_id,
        created_by: actor.id,
        idempotency_key: idempotencyKey,
        stock_pool_id: poolId,
        movement_type: 'adjust',
        weight_change_mg: weightChangeMg,
        reason,
      });
      await writeAudit(trx, {
        branchId: actor.branch_id,
        user: actor,
        action: 'stock_adjusted',
        module: 'stock',
        recordId: movementId,
        previous: { poolId, weightMg: pool.current_weight_mg, version: pool.version },
        next: { poolId, weightMg: newWeight, version: expectedVersion + 1, changeMg: weightChangeMg, reason },
      });
      return { replayed: false, movementId, pool: { ...poolView(pool), weightMg: newWeight, version: expectedVersion + 1 } };
    });
  }

  // Creates an empty pool of bulk metal. (Phase 8 adds the proper stock screens; this is used by
  // the server command "pool:add" so the safe-change rules can be tried before then.)
  async function createPool(actor, { name, metalCode, purity }) {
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
        id, branch_id: actor.branch_id, created_by: actor.id, pool_type: 'bulk', name,
        metal_type_id: found.metal_type_id, purity_id: found.purity_id, current_weight_mg: 0, total_cost_paise: 0,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'stock_pool_created', module: 'stock', recordId: id, next: { name, metalCode, purity } });
    });
    return { id };
  }

  return { listPools, adjustPool, createPool };
}

module.exports = { createStockService };
