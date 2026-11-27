const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { hashPassword, verifyPassword, verifyAgainstDecoy } = require('./passwords');
const { newToken, hashToken } = require('./tokens');
const { writeAudit } = require('../services/audit');

// What the apps are allowed to know about a user (never the password hash).
function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    mustChangePassword: user.must_change_password === 1,
  };
}

const iso = (date) => date.toISOString();

// Ends sessions. Used when a password changes or a person is switched off.
async function revokeUserSessions(db, config, userId, reason, exceptSessionId = null) {
  const now = iso(config.clock());
  const query = db('sessions').where({ user_id: userId }).whereNull('revoked_at');
  if (exceptSessionId) query.whereNot({ id: exceptSessionId });
  await query.update({ revoked_at: now, revoked_reason: reason, updated_at: now, version: db.raw('version + 1') });
}

// Logging in and out, sessions, and changing your own password.
function createAuthService(db, config) {
  async function getSystemUser() {
    return db('users').where({ is_system: 1 }).first();
  }

  // Looks at the recent wrong passwords for a username. 10 wrong in a row lock the username for
  // 5 minutes, counted from the 10th wrong attempt (and again from the 20th, and so on). A correct
  // login starts the count again. It works the same for usernames that do not exist, so the
  // answer does not reveal which usernames are real.
  async function lockStatus(handle, username, now) {
    // "rowid" is the order rows were saved in, which stays correct even when two attempts have
    // the same timestamp.
    const [{ lastSuccessRow }] = await handle.raw(
      'select coalesce(max(rowid), 0) as lastSuccessRow from login_attempts where username = ? and succeeded = 1',
      [username]
    );
    const failures = () => handle('login_attempts').where({ username, succeeded: 0 }).whereRaw('rowid > ?', [lastSuccessRow]);

    const { total } = await failures().count({ total: '*' }).first();
    if (total < config.maxFailedAttempts) return { locked: false };

    const lockingAttempt = Math.floor(total / config.maxFailedAttempts) * config.maxFailedAttempts;
    const row = await failures().orderByRaw('rowid').offset(lockingAttempt - 1).first();
    const until = new Date(row.created_at).getTime() + config.lockMs;
    const retryAfterMs = until - now.getTime();
    return retryAfterMs > 0 ? { locked: true, retryAfterMs } : { locked: false };
  }

  function lockedError(retryAfterMs) {
    const minutes = Math.max(1, Math.ceil(retryAfterMs / 60000));
    return new HttpError(429, `Too many wrong attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, {
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    });
  }

  // Saves a failed attempt and decides which error to show. Returns the error to throw.
  async function recordFailure({ username, user, system, ip, action }) {
    const now = config.clock();
    return db.transaction(async (trx) => {
      await trx('login_attempts').insert({
        id: randomUUID(),
        branch_id: (user || system).branch_id,
        created_by: (user || system).id,
        created_at: iso(now),
        updated_at: iso(now),
        username,
        user_id: user ? user.id : null,
        succeeded: 0,
        ip_address: ip || null,
      });

      const lock = await lockStatus(trx, username, now);
      // Failures for usernames that do not exist are not written to the audit history, so
      // someone guessing usernames cannot fill it up.
      if (user) {
        await writeAudit(trx, { branchId: user.branch_id, user, action, module: 'auth', recordId: user.id, next: { ip } });
        if (lock.locked) {
          await writeAudit(trx, { branchId: user.branch_id, user, action: 'account_locked', module: 'auth', recordId: user.id, next: { ip } });
        }
      }
      return lock.locked ? lockedError(lock.retryAfterMs) : null;
    });
  }

  async function login({ username, password, client, ip, userAgent }) {
    const name = String(username).trim().toLowerCase();
    const now = config.clock();
    const system = await getSystemUser();

    const lock = await lockStatus(db, name, now);
    if (lock.locked) throw lockedError(lock.retryAfterMs);

    const user = await db('users').where({ username: name }).first();
    let passwordOk = false;
    if (user && user.password_hash) {
      passwordOk = await verifyPassword(password, user.password_hash);
    } else {
      await verifyAgainstDecoy(password);
    }

    // A wrong password, an unknown username and a switched-off account all give the same answer.
    if (!passwordOk || user.is_active !== 1 || user.is_system === 1) {
      const error = await recordFailure({ username: name, user, system, ip, action: 'login_failed' });
      throw error || new HttpError(401, 'Wrong username or password.');
    }

    const isMobile = client === 'mobile';
    const idleMs = isMobile ? config.mobileIdleMs : config.computerIdleMs;
    const absoluteMs = isMobile ? config.mobileAbsoluteMs : config.computerAbsoluteMs;
    const absoluteExpires = new Date(now.getTime() + absoluteMs);
    const idleExpires = new Date(Math.min(now.getTime() + idleMs, absoluteExpires.getTime()));
    const token = newToken();

    await db.transaction(async (trx) => {
      await trx('login_attempts').insert({
        id: randomUUID(), branch_id: user.branch_id, created_by: user.id, created_at: iso(now), updated_at: iso(now),
        username: name, user_id: user.id, succeeded: 1, ip_address: ip || null,
      });
      await trx('sessions').insert({
        id: randomUUID(), branch_id: user.branch_id, created_by: user.id, created_at: iso(now), updated_at: iso(now),
        user_id: user.id, token_hash: hashToken(token), client_type: isMobile ? 'mobile' : 'computer',
        ip_address: ip || null, user_agent: userAgent ? String(userAgent).slice(0, 300) : null,
        last_seen_at: iso(now), idle_expires_at: iso(idleExpires), absolute_expires_at: iso(absoluteExpires),
      });
      await trx('users').where({ id: user.id }).update({ last_login_at: iso(now), updated_at: iso(now), version: trx.raw('version + 1') });
      await writeAudit(trx, { branchId: user.branch_id, user, action: 'login', module: 'auth', recordId: user.id, next: { client: isMobile ? 'mobile' : 'computer', ip } });
    });

    return { token, expiresAt: iso(idleExpires), absoluteExpiresAt: iso(absoluteExpires), user: publicUser(user) };
  }

  // Finds the person behind a session token, or returns null if the token is unknown, ended or expired.
  async function authenticate(token) {
    if (!token) return null;
    const session = await db('sessions').where({ token_hash: hashToken(token) }).whereNull('revoked_at').first();
    if (!session) return null;

    const now = config.clock();
    if (now >= new Date(session.idle_expires_at) || now >= new Date(session.absolute_expires_at)) return null;

    const user = await db('users').where({ id: session.user_id }).first();
    if (!user || user.is_active !== 1) return null;

    // Moves the idle limit forward, saving to the database only now and then.
    if (now.getTime() - new Date(session.last_seen_at).getTime() >= config.touchEveryMs) {
      const idleMs = session.client_type === 'mobile' ? config.mobileIdleMs : config.computerIdleMs;
      const idleExpires = new Date(Math.min(now.getTime() + idleMs, new Date(session.absolute_expires_at).getTime()));
      await db('sessions').where({ id: session.id }).update({
        last_seen_at: iso(now), idle_expires_at: iso(idleExpires), updated_at: iso(now), version: db.raw('version + 1'),
      });
      session.idle_expires_at = iso(idleExpires);
    }
    return { user, session };
  }

  async function logout({ user, session }) {
    await db.transaction(async (trx) => {
      const now = iso(config.clock());
      await trx('sessions').where({ id: session.id }).update({ revoked_at: now, revoked_reason: 'logout', updated_at: now, version: trx.raw('version + 1') });
      await writeAudit(trx, { branchId: user.branch_id, user, action: 'logout', module: 'auth', recordId: user.id });
    });
  }

  async function changeOwnPassword({ user, session }, { currentPassword, newPassword }, { ip } = {}) {
    const name = user.username.toLowerCase();
    const system = await getSystemUser();
    const lock = await lockStatus(db, name, config.clock());
    if (lock.locked) throw lockedError(lock.retryAfterMs);

    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      const error = await recordFailure({ username: name, user, system, ip, action: 'password_change_failed' });
      throw error || new HttpError(400, 'The current password is wrong.');
    }
    if (newPassword === currentPassword) {
      throw new HttpError(400, 'Choose a new password that is different from the current one.');
    }
    if (newPassword.toLowerCase() === user.username.toLowerCase()) {
      throw new HttpError(400, 'The password must not be the same as the username.');
    }

    const newHash = await hashPassword(newPassword);
    await db.transaction(async (trx) => {
      const now = iso(config.clock());
      await trx('users').where({ id: user.id }).update({
        password_hash: newHash, must_change_password: 0, updated_at: now, version: trx.raw('version + 1'),
      });
      // Knowing the right current password counts as a successful sign-in for the wrong-password count.
      await trx('login_attempts').insert({
        id: randomUUID(), branch_id: user.branch_id, created_by: user.id, created_at: now, updated_at: now,
        username: name, user_id: user.id, succeeded: 1, ip_address: ip || null,
      });
      // Every other login of this person ends, in case someone else had the old password.
      await revokeUserSessions(trx, config, user.id, 'password_changed', session.id);
      await writeAudit(trx, { branchId: user.branch_id, user, action: 'password_changed', module: 'users', recordId: user.id });
    });
  }

  return { login, authenticate, logout, changeOwnPassword };
}

module.exports = { createAuthService, publicUser, revokeUserSessions };
