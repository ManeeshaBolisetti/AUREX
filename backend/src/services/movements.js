const MAX_MOVEMENTS = 500;

// The history of stock changes, newest first, for one item, one pool, or everything. Every
// change is a row that is never edited; a mistake is cancelled by a "reversal" row, and
// "reversedByMovementId" tells which rows have already been cancelled.
async function listMovements(db, { itemId, poolId, limit = 100 } = {}) {
  const query = db('stock_movements as mv')
    .leftJoin('users as u', 'u.id', 'mv.created_by')
    .leftJoin('items as i', 'i.id', 'mv.item_id')
    .leftJoin('stock_pools as sp', 'sp.id', 'mv.stock_pool_id')
    .leftJoin('stock_movements as rv', 'rv.reverses_movement_id', 'mv.id')
    .select(
      'mv.id', 'mv.movement_type', 'mv.weight_change_mg', 'mv.cost_change_paise', 'mv.reason', 'mv.created_at',
      'mv.item_id', 'mv.stock_pool_id', 'mv.reverses_movement_id', 'mv.reference_type', 'mv.reference_id',
      'u.display_name as created_by_name', 'i.item_code', 'i.name as item_name', 'sp.name as pool_name',
      'rv.id as reversed_by_movement_id'
    );
  if (itemId) query.where('mv.item_id', itemId);
  if (poolId) query.where('mv.stock_pool_id', poolId);
  const rows = await query.orderBy('mv.created_at', 'desc').orderByRaw('mv.rowid desc').limit(Math.min(Math.max(limit, 1), MAX_MOVEMENTS));
  return rows.map((row) => ({
    id: row.id,
    type: row.movement_type,
    weightChangeMg: row.weight_change_mg,
    costChangePaise: row.cost_change_paise,
    reason: row.reason || null,
    createdAt: row.created_at,
    createdBy: row.created_by_name || null,
    itemId: row.item_id,
    itemCode: row.item_code || null,
    itemName: row.item_name || null,
    poolId: row.stock_pool_id,
    poolName: row.pool_name || null,
    reversesMovementId: row.reverses_movement_id,
    reversedByMovementId: row.reversed_by_movement_id || null,
    referenceType: row.reference_type || null,
    referenceId: row.reference_id || null,
  }));
}

module.exports = { listMovements };
