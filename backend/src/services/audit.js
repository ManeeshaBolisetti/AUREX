const { randomUUID } = require('node:crypto');

// Writes one row to the audit history (who did what, when). Always call it inside the same
// transaction as the change it describes, so the change and its record are saved together or
// not at all. Never put passwords, tokens or keys in previous/next values.
async function writeAudit(db, { branchId, user, action, module, recordId, previous, next, deviceInfo }) {
  await db('audit_logs').insert({
    id: randomUUID(),
    branch_id: branchId,
    created_by: user.id,
    user_id: user.id,
    user_name: user.display_name || user.username,
    action,
    module,
    record_id: recordId || null,
    previous_values: previous === undefined ? null : JSON.stringify(previous),
    new_values: next === undefined ? null : JSON.stringify(next),
    device_info: deviceInfo || null,
  });
}

module.exports = { writeAudit };
