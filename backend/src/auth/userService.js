const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { hashPassword } = require('./passwords');
const { passwordSchema, usernameSchema, displayNameSchema, parseOrThrow } = require('./schemas');
const { revokeUserSessions } = require('./authService');
const { writeAudit } = require('../services/audit');

const iso = (date) => date.toISOString();

// Adding staff, resetting passwords and switching people on or off.
function createUserService(db, config) {
  function checkPassword(password, username) {
    const checked = parseOrThrow(passwordSchema(config), password);
    if (checked.toLowerCase() === String(username).toLowerCase()) {
      throw new HttpError(400, 'The password must not be the same as the username.');
    }
    return checked;
  }

  async function findStaff(id) {
    const target = await db('users').where({ id, is_system: 0 }).first();
    if (!target) throw new HttpError(404, 'That person was not found.');
    return target;
  }

  async function list() {
    const rows = await db('users').where({ is_system: 0 }).orderBy('username');
    return rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      isActive: row.is_active === 1,
      mustChangePassword: row.must_change_password === 1,
      lastLoginAt: row.last_login_at,
      createdAt: row.created_at,
    }));
  }

  // "actor" is the person doing it. By default the new person must choose their own password at
  // first login ("mustChangePassword"); the first account made on the shop PC is the exception.
  async function create(actor, input, { mustChangePassword = true } = {}) {
    // Usernames are always saved in lower case, so "Asha" and "asha" are the same person.
    const username = parseOrThrow(usernameSchema, input.username).toLowerCase();
    const displayName = parseOrThrow(displayNameSchema, input.displayName);
    const password = checkPassword(input.password, username);
    const passwordHash = await hashPassword(password);
    const now = iso(config.clock());
    const id = randomUUID();

    try {
      await db.transaction(async (trx) => {
        await trx('users').insert({
          id, branch_id: actor.branch_id, created_by: actor.id, created_at: now, updated_at: now,
          username, display_name: displayName, password_hash: passwordHash, must_change_password: mustChangePassword ? 1 : 0,
        });
        await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'user_created', module: 'users', recordId: id, next: { username, displayName } });
      });
    } catch (error) {
      if (/UNIQUE constraint failed/.test(error.message) && /username/.test(error.message)) {
        throw new HttpError(409, 'That username is already taken.');
      }
      throw error;
    }
    return { id, username, displayName };
  }

  // Sets a new temporary password. The person must change it at their next login.
  async function resetPassword(actor, targetId, newPassword) {
    const target = await findStaff(targetId);
    if (target.id === actor.id) {
      throw new HttpError(400, 'To change your own password, use "Change password".');
    }
    const passwordHash = await hashPassword(checkPassword(newPassword, target.username));

    await db.transaction(async (trx) => {
      const now = iso(config.clock());
      await trx('users').where({ id: target.id }).update({
        password_hash: passwordHash, must_change_password: 1, updated_at: now, version: trx.raw('version + 1'),
      });
      await revokeUserSessions(trx, config, target.id, 'password_reset');
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'password_reset', module: 'users', recordId: target.id, next: { username: target.username } });
    });
  }

  async function setActive(actor, targetId, active) {
    const target = await findStaff(targetId);
    if (!active && target.id === actor.id) {
      throw new HttpError(400, 'You cannot switch off your own account.');
    }

    await db.transaction(async (trx) => {
      if (!active) {
        const { total } = await trx('users').where({ is_system: 0, is_active: 1 }).whereNot({ id: target.id }).count({ total: '*' }).first();
        if (total === 0) throw new HttpError(400, 'At least one person must stay active.');
      }
      if ((target.is_active === 1) === active) return;

      const now = iso(config.clock());
      await trx('users').where({ id: target.id }).update({ is_active: active ? 1 : 0, updated_at: now, version: trx.raw('version + 1') });
      if (!active) await revokeUserSessions(trx, config, target.id, 'user_deactivated');
      await writeAudit(trx, {
        branchId: actor.branch_id, user: actor, action: active ? 'user_activated' : 'user_deactivated', module: 'users',
        recordId: target.id, previous: { isActive: target.is_active === 1 }, next: { isActive: active, username: target.username },
      });
    });
  }

  return { list, create, resetPassword, setActive };
}

module.exports = { createUserService };
