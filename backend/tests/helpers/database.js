const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createDatabase } = require('../../src/config/database');

// Creates a throwaway database, runs every migration on it, and cleans up afterwards.
async function setupDatabase(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-db-'));
  const db = createDatabase(path.join(folder, 'test.sqlite'));
  await db.migrate.latest();

  t.after(async () => {
    await db.destroy();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const branch = await db('branches').first();
  const user = await db('users').where({ username: 'system' }).first();
  const gold = await db('metal_types').where({ code: 'GOLD' }).first();
  const purity22 = await db('purities').where({ name: '22K' }).first();

  // The columns every row needs.
  const base = () => ({ id: randomUUID(), branch_id: branch.id, created_by: user.id });

  const ctx = { db, branch, user, gold, purity22, base, folder, databaseFile: path.join(folder, 'test.sqlite') };

  ctx.addCustomer = async (overrides = {}) => {
    const row = { ...base(), name: 'Example customer', mobile: '9876543210', registered_on: '2026-11-26', ...overrides };
    await db('customers').insert(row);
    return row;
  };

  ctx.addCategory = async (overrides = {}) => {
    const row = { ...base(), name: `Rings ${randomUUID()}`, ...overrides };
    await db('categories').insert(row);
    return row;
  };

  ctx.addItem = async (overrides = {}) => {
    const category = overrides.category_id ? null : await ctx.addCategory();
    const row = {
      ...base(),
      item_code: `GR-${randomUUID().slice(0, 8)}`,
      name: 'Gold ring',
      category_id: category ? category.id : overrides.category_id,
      metal_type_id: gold.id,
      purity_id: purity22.id,
      gross_weight_mg: 5000,
      stone_weight_mg: 0,
      other_deduction_mg: 0,
      net_weight_mg: 5000,
      purchase_cost_paise: 3000000,
      ...overrides,
    };
    await db('items').insert(row);
    return row;
  };

  ctx.addOrder = async (customerId, overrides = {}) => {
    const row = {
      ...base(),
      order_number: `ORD-${randomUUID().slice(0, 6)}`,
      customer_id: customerId,
      order_date: '2026-11-26',
      ...overrides,
    };
    await db('orders').insert(row);
    return row;
  };

  // Rs. 34,100.00 of items, Rs. 1,000.00 discount, Rs. 33,100.00 total (all in paise).
  ctx.addInvoice = async (customerId, overrides = {}) => {
    const row = {
      ...base(),
      invoice_number: `INV-${randomUUID().slice(0, 6)}`,
      customer_id: customerId,
      invoice_date: '2026-11-26',
      items_total_paise: 3410000,
      discount_paise: 100000,
      other_charges_paise: 0,
      tax_amount_paise: 0,
      total_paise: 3310000,
      exchange_credit_paise: 0,
      advance_applied_paise: 0,
      ...overrides,
    };
    await db('invoices').insert(row);
    return row;
  };

  ctx.addPayment = async (overrides = {}) => {
    const row = {
      ...base(),
      direction: 'in',
      purpose: 'payment',
      method: 'upi',
      amount_paise: 1000000,
      paid_on: '2026-11-26',
      ...overrides,
    };
    await db('payments').insert(row);
    return row;
  };

  return ctx;
}

module.exports = { setupDatabase };
