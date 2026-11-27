const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { newToken, hashToken, newPairingCode, hashPairingCode, normalizePairingCode, CODE_LENGTH } = require('./tokens');
const { writeAudit } = require('../services/audit');

const iso = (date) => date.toISOString();
const MINUTE = 60 * 1000;

// Approved computers. A computer is approved by typing a one-time pairing code; it then gets
// a secret key that its browser sends with every request. Computer-only actions need that key.
function createDeviceService(db, config) {
  // How many wrong pairing codes each person typed recently. Kept in memory: it only needs to
  // slow down guessing.
  const wrongCodes = new Map();

  function tooManyWrongCodes(userId, now) {
    const recent = (wrongCodes.get(userId) || []).filter((time) => now - time < config.pairingCodeMs);
    wrongCodes.set(userId, recent);
    return recent.length >= config.maxPairingFailures;
  }

  // Returns the approved computer that owns this key, or null.
  async function verifyKey(key, { ip } = {}) {
    if (!key) return null;
    const device = await db('devices').where({ key_hash: hashToken(key) }).whereNull('revoked_at').first();
    if (!device) return null;

    const now = config.clock();
    if (!device.last_seen_at || now.getTime() - new Date(device.last_seen_at).getTime() >= 10 * MINUTE) {
      await db('devices').where({ id: device.id }).update({
        last_seen_at: iso(now), last_ip_address: ip || null, updated_at: iso(now), version: db.raw('version + 1'),
      });
    }
    return { id: device.id, name: device.name };
  }

  // "actor" is a person on an approved computer (or the person a server command acts for).
  async function createPairingCode(actor, { via } = {}) {
    const code = newPairingCode();
    const now = config.clock();
    const expiresAt = iso(new Date(now.getTime() + config.pairingCodeMs));

    await db.transaction(async (trx) => {
      const id = randomUUID();
      await trx('device_pairing_codes').insert({
        id, branch_id: actor.branch_id, created_by: actor.id, created_at: iso(now), updated_at: iso(now),
        code_hash: hashPairingCode(code), expires_at: expiresAt,
      });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'pairing_code_created', module: 'devices', recordId: id, next: { expiresAt, via: via || 'website' } });
    });
    return { code, expiresAt };
  }

  // Approves the computer the person is using. Returns the secret key, shown only this once.
  async function pair(actor, { code, name }, { ip, userAgent } = {}) {
    const now = config.clock();
    if (tooManyWrongCodes(actor.id, now.getTime())) {
      throw new HttpError(429, 'Too many wrong codes. Wait 10 minutes and ask for a new code.');
    }
    if (normalizePairingCode(code).length !== CODE_LENGTH) {
      throw new HttpError(400, 'Enter the 8-character code, for example K7P2-9XQM.');
    }

    const row = await db('device_pairing_codes').where({ code_hash: hashPairingCode(code) }).whereNull('used_at').where('expires_at', '>', iso(now)).first();
    if (!row) {
      wrongCodes.set(actor.id, [...(wrongCodes.get(actor.id) || []), now.getTime()]);
      await db.transaction((trx) => writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'pairing_failed', module: 'devices', next: { ip } }));
      throw new HttpError(400, 'That code is wrong, already used, or has expired.');
    }

    const key = newToken();
    const deviceId = randomUUID();
    const deviceName = String(name || '').trim().slice(0, 60) || 'Shop computer';

    await db.transaction(async (trx) => {
      await trx('devices').insert({
        id: deviceId, branch_id: actor.branch_id, created_by: actor.id, created_at: iso(now), updated_at: iso(now),
        name: deviceName, key_hash: hashToken(key), last_seen_at: iso(now), last_ip_address: ip || null,
      });
      // The code is used up in the same step; if someone else used it first, this finds no row.
      const used = await trx('device_pairing_codes').where({ id: row.id }).whereNull('used_at').update({
        used_at: iso(now), device_id: deviceId, updated_at: iso(now), version: trx.raw('version + 1'),
      });
      if (used !== 1) throw new HttpError(400, 'That code is wrong, already used, or has expired.');
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'device_approved', module: 'devices', recordId: deviceId, next: { name: deviceName, ip }, deviceInfo: userAgent ? String(userAgent).slice(0, 300) : null });
    });
    return { deviceKey: key, device: { id: deviceId, name: deviceName } };
  }

  async function list() {
    const rows = await db('devices').leftJoin('users', 'users.id', 'devices.created_by')
      .select('devices.*', 'users.display_name as approved_by_name').orderBy('devices.created_at', 'desc');
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      approvedBy: row.approved_by_name,
      approvedAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      revokedAt: row.revoked_at,
    }));
  }

  async function revoke(actor, id) {
    const device = await db('devices').where({ id }).first();
    if (!device) throw new HttpError(404, 'That computer was not found.');
    if (device.revoked_at) throw new HttpError(409, 'That computer is already switched off.');

    await db.transaction(async (trx) => {
      const now = iso(config.clock());
      await trx('devices').where({ id }).update({ revoked_at: now, revoked_by: actor.id, updated_at: now, version: trx.raw('version + 1') });
      await writeAudit(trx, { branchId: actor.branch_id, user: actor, action: 'device_revoked', module: 'devices', recordId: id, next: { name: device.name } });
    });
  }

  return { verifyKey, createPairingCode, pair, list, revoke };
}

module.exports = { createDeviceService };
