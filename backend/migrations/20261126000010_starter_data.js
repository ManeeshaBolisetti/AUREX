const crypto = require('node:crypto');

// Starter data the system needs to work: the Main branch, the system user, shop settings,
// metals, purities, expense categories and document number counters. Everything here can be
// edited later (nothing is deleted; unwanted rows can be marked inactive).
exports.up = async (knex) => {
  const branchId = crypto.randomUUID();
  const systemUserId = crypto.randomUUID();

  await knex('branches').insert({ id: branchId, name: 'Main', code: 'MAIN' });
  // Starter rows are created by the "system" user, which cannot log in.
  await knex('users').insert({
    id: systemUserId,
    branch_id: branchId,
    username: 'system',
    display_name: 'System',
    is_system: 1,
  });

  const base = () => ({ id: crypto.randomUUID(), branch_id: branchId, created_by: systemUserId });

  await knex('settings').insert([
    { ...base(), key: 'shop_name', value: 'AUREX' },
    { ...base(), key: 'currency', value: 'INR' },
    { ...base(), key: 'timezone', value: 'Asia/Kolkata' },
  ]);

  const gold = { ...base(), code: 'GOLD', name: 'Gold' };
  const silver = { ...base(), code: 'SILVER', name: 'Silver' };
  await knex('metal_types').insert([gold, silver]);

  // fineness_per_thousand: parts of pure metal in 1000 parts (916 = 22K gold).
  const purities = [
    [gold, '24K', 999],
    [gold, '22K', 916],
    [gold, '18K', 750],
    [gold, '14K', 585],
    [silver, '999', 999],
    [silver, '925', 925],
    [silver, '800', 800],
  ];
  await knex('purities').insert(
    purities.map(([metal, name, fineness]) => ({ ...base(), metal_type_id: metal.id, name, fineness_per_thousand: fineness }))
  );

  const expenseCategories = ['Rent', 'Electricity', 'Salaries', 'Transport', 'Repairs', 'Packaging', 'Other'];
  await knex('expense_categories').insert(expenseCategories.map((name) => ({ ...base(), name })));

  // Documents are numbered INV-000001, ORD-000001 and EST-000001, one continuous count each.
  await knex('document_sequences').insert([
    { ...base(), kind: 'invoice', prefix: 'INV', next_number: 1 },
    { ...base(), kind: 'order', prefix: 'ORD', next_number: 1 },
    { ...base(), kind: 'estimate', prefix: 'EST', next_number: 1 },
  ]);
};

// The tables are emptied when the setup migration is rolled back; nothing extra to undo here.
exports.down = async (knex) => {
  await knex('document_sequences').del();
  await knex('expense_categories').del();
  await knex('purities').del();
  await knex('metal_types').del();
  await knex('settings').del();
  await knex('users').del();
  await knex('branches').del();
};
