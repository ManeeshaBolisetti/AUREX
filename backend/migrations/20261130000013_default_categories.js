const crypto = require('node:crypto');

// Starter jewellery categories, so items can be added straight away. Shop staff can add more
// from the Stock page; unwanted ones can be switched off but never deleted.
exports.up = async (knex) => {
  const branch = await knex('branches').first();
  const system = await knex('users').where({ username: 'system' }).first();
  const names = ['Ring', 'Necklace', 'Chain', 'Bangle', 'Bracelet', 'Earring', 'Pendant', 'Coin', 'Other'];
  await knex('categories').insert(names.map((name) => ({ id: crypto.randomUUID(), branch_id: branch.id, created_by: system.id, name })));
};

// Removes only the starter categories (those made by the system user). The delete protection is
// switched off for that one step and straight back on.
exports.down = async (knex) => {
  const system = await knex('users').where({ username: 'system' }).first();
  await knex.raw('drop trigger if exists categories_no_delete');
  await knex('categories').where({ created_by: system.id }).del();
  await knex.raw("create trigger categories_no_delete before delete on categories begin select raise(abort, 'categories rows cannot be deleted. Mark them inactive or cancelled instead.'); end");
};
