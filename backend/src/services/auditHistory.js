const MAX_ROWS = 500;

// The PC's own midnight for a date like "2026-11-27", as the UTC text the audit rows use.
const startOfDay = (dateText) => {
  const [year, month, day] = dateText.split('-').map(Number);
  return new Date(year, month - 1, day).toISOString();
};

const parseJson = (text) => {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

// Reads the audit history (who did what, when). It only ever reads: the database itself refuses
// any change or delete on audit rows.
function createAuditHistoryService(db) {
  // The rows matching the filters, newest first. "from" and "to" are whole days on the PC clock.
  function query({ from, to, module, action, userId, search } = {}) {
    const q = db('audit_logs');
    if (from) q.where('created_at', '>=', startOfDay(from));
    if (to) {
      const [year, month, day] = to.split('-').map(Number);
      q.where('created_at', '<', new Date(year, month - 1, day + 1).toISOString());
    }
    if (module) q.where('module', module);
    if (action) q.where('action', action);
    if (userId) q.where('user_id', userId);
    if (search) {
      const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      q.where((w) => w.whereRaw("action like ? escape '\\'", [like]).orWhereRaw("user_name like ? escape '\\'", [like]).orWhere('record_id', search));
    }
    return q;
  }

  const toEntry = (row) => ({
    id: row.id,
    at: row.created_at,
    userId: row.user_id,
    userName: row.user_name,
    action: row.action,
    module: row.module,
    recordId: row.record_id,
    previous: parseJson(row.previous_values),
    next: parseJson(row.new_values),
    device: row.device_info,
  });

  async function list(filters = {}) {
    const limit = Math.min(filters.limit || 100, MAX_ROWS);
    const offset = filters.offset || 0;
    const total = (await query(filters).count({ n: '*' }).first()).n;
    const rows = await query(filters).orderBy('created_at', 'desc').orderByRaw('rowid desc').limit(limit).offset(offset);
    return { total, limit, offset, entries: rows.map(toEntry) };
  }

  // Every row for a report (same filters, oldest first so the story reads in order).
  async function all(filters = {}, max) {
    const rows = await query(filters).orderBy('created_at', 'asc').orderByRaw('rowid asc').limit(max + 1);
    return rows.map(toEntry);
  }

  // The choices for the filter drop-downs.
  async function choices() {
    const [modules, actions, users] = await Promise.all([
      db('audit_logs').distinct('module').orderBy('module'),
      db('audit_logs').distinct('action').orderBy('action'),
      db('audit_logs').distinct('user_id', 'user_name').orderBy('user_name'),
    ]);
    return {
      modules: modules.map((row) => row.module),
      actions: actions.map((row) => row.action),
      users: users.map((row) => ({ id: row.user_id, name: row.user_name })),
    };
  }

  return { list, all, choices };
}

module.exports = { createAuditHistoryService };
