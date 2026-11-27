const { standardColumns, flag, oneOf } = require('../src/db/schema');
const { protectTables, unprotectTables } = require('../src/db/protection');

// Tables added in Phase 5 (logins). Copied here so this migration never changes if the shared
// lists change later.
const APPEND_ONLY = ['login_attempts'];
const NO_DELETE = ['sessions', 'devices', 'device_pairing_codes'];

// Logins: sessions, approved computers, one-time pairing codes and login attempts.
// Secrets (session tokens, computer keys, pairing codes) are never stored: only a one-way hash
// of each, so a stolen database file does not give anyone a working login.
exports.up = async (knex) => {
  // Set when a password was set or reset by someone else: the person must choose their own
  // password at the next login.
  await knex.raw(
    'alter table users add column must_change_password integer not null default 0 check (must_change_password in (0, 1))'
  );

  // One row per login. A session ends when it is revoked or when it expires.
  await knex.schema.createTable('sessions', (t) => {
    standardColumns(knex, t);
    t.text('user_id').notNullable().references('id').inTable('users');
    t.text('token_hash').notNullable().unique();
    // 'computer' = the browser on a shop computer, 'mobile' = the phone app.
    t.text('client_type').notNullable();
    oneOf(t, 'client_type', ['computer', 'mobile']);
    t.text('ip_address');
    t.text('user_agent');
    t.text('last_seen_at').notNullable();
    // The session ends if it is idle past this time, or past the absolute limit.
    t.text('idle_expires_at').notNullable();
    t.text('absolute_expires_at').notNullable();
    t.text('revoked_at');
    t.text('revoked_reason');
    t.index(['user_id']);
    t.check('(revoked_at is null) = (revoked_reason is null)', [], 'sessions_revoke_details');
  });

  // A computer that is allowed to do computer-only work (orders, invoices, payments, staff).
  await knex.schema.createTable('devices', (t) => {
    standardColumns(knex, t);
    t.text('name').notNullable();
    t.text('key_hash').notNullable().unique();
    t.text('last_seen_at');
    t.text('last_ip_address');
    t.text('revoked_at');
    t.text('revoked_by').references('id').inTable('users');
    t.check('(revoked_at is null) = (revoked_by is null)', [], 'devices_revoke_details');
  });

  // A one-time code used to approve a new computer. It works once, for a short time.
  await knex.schema.createTable('device_pairing_codes', (t) => {
    standardColumns(knex, t);
    t.text('code_hash').notNullable().unique();
    t.text('expires_at').notNullable();
    t.text('used_at');
    t.text('device_id').references('id').inTable('devices');
    t.check('(used_at is null) = (device_id is null)', [], 'pairing_codes_use_details');
  });

  // Every login attempt, good or bad. Used to lock an account after too many wrong passwords.
  // The password is never stored. user_id is empty when the username does not exist.
  await knex.schema.createTable('login_attempts', (t) => {
    standardColumns(knex, t);
    t.text('username').notNullable();
    t.text('user_id').references('id').inTable('users');
    flag(t, 'succeeded', false);
    t.text('ip_address');
    t.index(['username', 'created_at']);
  });

  // Usernames are saved in lower case. This makes the database itself refuse "Asha" when "asha"
  // exists, even if some code forgot to lower-case it.
  await knex.raw('create unique index users_username_lower on users (lower(username))');

  await protectTables(knex, { appendOnly: APPEND_ONLY, noDelete: NO_DELETE });
};

exports.down = async (knex) => {
  await unprotectTables(knex, { appendOnly: APPEND_ONLY, noDelete: NO_DELETE });
  await knex.raw('drop index if exists users_username_lower');
  await knex.schema.dropTable('login_attempts');
  await knex.schema.dropTable('device_pairing_codes');
  await knex.schema.dropTable('devices');
  await knex.schema.dropTable('sessions');
  await knex.raw('alter table users drop column must_change_password');
};
