const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { randomUUID } = require('node:crypto');
const Database = require('better-sqlite3');
const { writeAudit } = require('../services/audit');
const { HttpError } = require('../utils/httpError');

const HOUR = 60 * 60 * 1000;

// 20261127-020000 in the PC's own time, used in backup file names.
function fileStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function fileHash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// Checks that a backup file is a healthy copy of the shop database. Returns { ok, problem }.
// "integrity_check" is SQLite's own self-test; the other checks make sure the file really holds
// shop data (and not an empty or unrelated database).
function verifyBackupFile(file) {
  let backup;
  try {
    backup = new Database(file, { readonly: true, fileMustExist: true });
    const integrity = backup.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') return { ok: false, problem: `SQLite integrity check failed: ${integrity}` };
    if (backup.pragma('foreign_key_check').length > 0) return { ok: false, problem: 'Some records point to rows that do not exist.' };
    const tables = new Set(backup.prepare("select name from sqlite_master where type = 'table'").all().map((row) => row.name));
    if (!tables.has('branches') || !tables.has('knex_migrations')) return { ok: false, problem: 'The file does not look like a shop database.' };
    const branches = backup.prepare('select count(*) as n from branches').get().n;
    const migrations = backup.prepare('select count(*) as n from knex_migrations').get().n;
    if (branches < 1 || migrations < 1) return { ok: false, problem: 'The file does not look like a shop database.' };
    return { ok: true };
  } catch (error) {
    return { ok: false, problem: `The file could not be read as a database: ${error.message}` };
  } finally {
    if (backup) backup.close();
  }
}

// Copies photo files that are missing (or a different size) from one folder to another. Photos
// are never deleted from the destination. Returns how many were copied and how many failed.
function mirrorPhotos(fromDir, toDir, { overwrite = true } = {}) {
  const result = { copied: 0, failed: 0 };
  if (!fromDir || !fs.existsSync(fromDir)) return result;
  fs.mkdirSync(toDir, { recursive: true });
  for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const source = path.join(fromDir, entry.name);
    const target = path.join(toDir, entry.name);
    try {
      if (fs.existsSync(target) && (!overwrite || fs.statSync(target).size === fs.statSync(source).size)) continue;
      fs.copyFileSync(source, `${target}.partial`);
      fs.renameSync(`${target}.partial`, target);
      result.copied += 1;
    } catch {
      fs.rmSync(`${target}.partial`, { force: true });
      result.failed += 1;
    }
  }
  return result;
}

// Makes safe copies of the database while the app is running. SQLite's own backup method is used
// (never a plain file copy, which could capture a half-written database).
// "photoDir" (optional) is the folder of item photos; they are copied next to the backups
// (a "photos" folder) because they are not inside the database file.
// Old local backup files are removed only after they are verified and safely on the external
// drive: see pruneOldBackups.
function createBackupService(db, { databaseFile, backupDir, externalDir, photoDir, keepDays = 30, minKeep = 10, clock = () => new Date() }) {
  const iso = () => clock().toISOString();

  // Every change to a backups_history row must raise its version by exactly 1.
  const updateRow = (id, fields) => db('backups_history').where({ id }).update({
    ...fields, updated_at: iso(), version: db.raw('version + 1'),
  });

  async function systemUser() {
    return db('users').where({ username: 'system' }).first();
  }

  // Copies one finished backup to the external drive and checks the copy is identical.
  // Returns the fields to save on the history row.
  function copyToExternal(localFile) {
    if (!externalDir) return { external_copy_status: 'not_attempted', external_copy_path: null, error_message: null };

    // The drive's parent folder must exist (E:\ when the drive is plugged in). Missing means the
    // drive is not connected, or the path in .env is wrong.
    if (!fs.existsSync(path.dirname(externalDir))) {
      return { external_copy_status: 'drive_missing', external_copy_path: null, error_message: `The external drive or folder was not found: ${path.dirname(externalDir)}` };
    }
    const target = path.join(externalDir, path.basename(localFile));
    try {
      fs.mkdirSync(externalDir, { recursive: true });
      fs.copyFileSync(localFile, `${target}.partial`);
      if (fileHash(localFile) !== fileHash(`${target}.partial`)) throw new Error('The copy does not match the original.');
      fs.renameSync(`${target}.partial`, target);
      return { external_copy_status: 'copied', external_copy_path: target, error_message: null };
    } catch (error) {
      fs.rmSync(`${target}.partial`, { force: true });
      return { external_copy_status: 'failed', external_copy_path: null, error_message: `Copy to the external drive failed: ${error.message}` };
    }
  }

  // Item photos live outside the database file, so they are copied next to the backups too.
  // A photo problem never fails the database backup; it is reported in the result and audit row.
  function backUpPhotos() {
    const local = mirrorPhotos(photoDir, path.join(backupDir, 'photos'));
    const onDrive = externalDir && fs.existsSync(path.dirname(externalDir)) ? mirrorPhotos(photoDir, path.join(externalDir, 'photos')) : null;
    return { copied: local.copied, failed: local.failed + (onDrive ? onDrive.failed : 0), externalCopied: onDrive ? onDrive.copied : 0 };
  }

  // Backups run one at a time (a double click, or a manual backup at the moment the daily one
  // starts, must not use the same files). A second request waits for the first.
  let queue = Promise.resolve();
  function runBackup(request) {
    const run = queue.then(() => makeBackup(request));
    queue = run.catch(() => {});
    return run;
  }

  // Makes a backup, checks it, and copies it to the external drive. "type" is 'automatic' or
  // 'manual'; "actor" is the person who asked (the system user for automatic backups).
  async function makeBackup({ type, actor }) {
    const user = actor || (await systemUser());
    const now = clock();
    // Two backups in the same second get different names ("-2", "-3"): none overwrites another.
    const stamp = `shopmanager-${fileStamp(now)}`;
    let fileName = `${stamp}.sqlite`;
    for (let n = 2; fs.existsSync(path.join(backupDir, fileName)) || (externalDir && fs.existsSync(path.join(externalDir, fileName))); n += 1) fileName = `${stamp}-${n}.sqlite`;
    const finalPath = path.join(backupDir, fileName);
    const id = randomUUID();

    fs.mkdirSync(backupDir, { recursive: true });
    await db('backups_history').insert({
      id, branch_id: user.branch_id, created_by: user.id, created_at: iso(), updated_at: iso(),
      backup_type: type, file_name: fileName, file_path: finalPath, status: 'started',
    });

    const partial = `${finalPath}.partial`;
    let source;
    try {
      // A half-made file never looks like a real backup: it only gets its final name once it
      // has been checked.
      source = new Database(databaseFile, { readonly: true, fileMustExist: true });
      await source.backup(partial);
      source.close();
      source = null;

      // A backup is one self-contained file: switch off WAL mode so no extra -wal/-shm files
      // appear next to it. (The running database switches WAL on again when it opens a file.)
      const copy = new Database(partial);
      try {
        copy.pragma('journal_mode = DELETE');
      } finally {
        copy.close();
      }

      const check = verifyBackupFile(partial);
      if (!check.ok) throw new Error(check.problem);
      fs.renameSync(partial, finalPath);

      const external = copyToExternal(finalPath);
      const photos = backUpPhotos();
      await updateRow(id, {
        status: 'completed', size_bytes: fs.statSync(finalPath).size, verification_status: 'ok',
        verified_at: iso(), completed_at: iso(), ...external,
      });
      await db.transaction((trx) => writeAudit(trx, {
        branchId: user.branch_id, user, action: 'backup_created', module: 'backups', recordId: id,
        next: { fileName, type, externalCopy: external.external_copy_status, photos },
      }));
      return { id, fileName, filePath: finalPath, status: 'completed', externalCopy: external.external_copy_status, externalCopyProblem: external.error_message, photos };
    } catch (error) {
      if (source) source.close();
      fs.rmSync(partial, { force: true });
      await updateRow(id, { status: 'failed', error_message: error.message, completed_at: iso() });
      await db.transaction((trx) => writeAudit(trx, {
        branchId: user.branch_id, user, action: 'backup_failed', module: 'backups', recordId: id, next: { fileName, type, error: error.message },
      }));
      return { id, fileName, filePath: finalPath, status: 'failed', error: error.message };
    }
  }

  // Tries again to copy recent backups that did not reach the external drive (for example when it
  // was unplugged). Returns how many reached it this time.
  async function retryExternalCopies() {
    if (!externalDir) return 0;
    const since = new Date(clock().getTime() - 14 * 24 * HOUR).toISOString();
    const waiting = await db('backups_history')
      .where({ status: 'completed' }).whereIn('external_copy_status', ['failed', 'drive_missing']).where('created_at', '>=', since)
      .orderBy('created_at', 'desc').limit(10);

    let copied = 0;
    for (const row of waiting) {
      if (!fs.existsSync(row.file_path)) continue;
      const result = copyToExternal(row.file_path);
      await updateRow(row.id, result);
      if (result.external_copy_status === 'copied') copied += 1;
    }
    return copied;
  }

  // The history list and any problems staff should know about.
  async function status() {
    const rows = await db('backups_history').orderBy('created_at', 'desc').limit(30);
    const history = rows.map((row) => ({
      id: row.id,
      type: row.backup_type,
      fileName: row.file_name,
      createdAt: row.created_at,
      status: row.status,
      sizeBytes: row.size_bytes,
      verification: row.verification_status,
      verifiedAt: row.verified_at,
      externalCopy: row.external_copy_status,
      problem: row.error_message,
    }));

    const alerts = [];
    const lastGood = rows.find((row) => row.status === 'completed');
    const now = clock().getTime();
    if (!lastGood) alerts.push({ level: 'error', code: 'NO_BACKUP', message: 'No backup has been made yet.' });
    else if (now - new Date(lastGood.created_at).getTime() > 36 * HOUR) alerts.push({ level: 'error', code: 'BACKUP_OLD', message: 'The last good backup is more than 36 hours old.' });
    if (rows[0] && rows[0].status === 'failed') alerts.push({ level: 'error', code: 'BACKUP_FAILED', message: `The latest backup failed: ${rows[0].error_message}` });
    if (lastGood && lastGood.verification_status === 'failed') alerts.push({ level: 'error', code: 'BACKUP_NOT_VALID', message: 'The latest backup failed its check. Make a new backup.' });
    if (!externalDir) alerts.push({ level: 'warning', code: 'EXTERNAL_NOT_SET', message: 'No external drive folder is set (BACKUP_EXTERNAL_DIR), so backups stay on this PC only.' });
    else if (lastGood && lastGood.external_copy_status !== 'copied') alerts.push({ level: 'error', code: 'EXTERNAL_COPY_MISSING', message: lastGood.error_message || 'The latest backup has not been copied to the external drive.' });

    return { externalConfigured: Boolean(externalDir), alerts, history };
  }

  // Checks a saved backup again, now: the file on this PC must still pass SQLite's own checks and,
  // when it was copied to the external drive, that copy must still be identical. The answer is
  // saved on the history row and in the audit history.
  async function verifyStored(id, actor) {
    const row = await db('backups_history').where({ id, status: 'completed' }).first();
    if (!row) throw new HttpError(404, 'That backup was not found.');

    const problems = [];
    let local = 'missing';
    if (fs.existsSync(row.file_path)) {
      const check = verifyBackupFile(row.file_path);
      local = check.ok ? 'ok' : 'failed';
      if (!check.ok) problems.push(`The backup file on this PC is not healthy: ${check.problem}`);
    } else {
      problems.push('The backup file is no longer on this PC (it may have been cleaned up).');
    }

    let external = 'not_copied';
    if (row.external_copy_status === 'copied') {
      if (!row.external_copy_path || !fs.existsSync(row.external_copy_path)) {
        external = 'missing';
        problems.push('The copy on the external drive was not found.');
      } else {
        const check = verifyBackupFile(row.external_copy_path);
        external = check.ok ? 'ok' : 'failed';
        if (!check.ok) problems.push(`The copy on the external drive is not healthy: ${check.problem}`);
      }
    }

    // A backup is good if at least one healthy copy exists and nothing that exists is damaged.
    const damaged = local === 'failed' || external === 'failed' || external === 'missing';
    const ok = !damaged && (local === 'ok' || external === 'ok');
    const user = actor || (await systemUser());
    await updateRow(id, { verification_status: ok ? 'ok' : 'failed', verified_at: iso() });
    await db.transaction((trx) => writeAudit(trx, {
      branchId: user.branch_id, user, action: 'backup_verified', module: 'backups', recordId: id,
      next: { fileName: row.file_name, ok, local, external, problems },
    }));
    return { id, fileName: row.file_name, ok, local, external, problems };
  }

  // Removes old backup files from this PC to save space. A file is removed only when ALL of these
  // are true: it is older than "keepDays", it is not one of the newest "minKeep" backups, it passed
  // its check, and a verified copy is on the external drive. History rows are never removed.
  async function pruneOldBackups() {
    if (!externalDir) return { removed: 0 };
    const cutoff = new Date(clock().getTime() - keepDays * 24 * HOUR).toISOString();
    const rows = await db('backups_history').where({ status: 'completed' }).orderBy('created_at', 'desc').orderByRaw('rowid desc');
    const candidates = rows.slice(minKeep).filter((row) => row.created_at < cutoff && row.verification_status === 'ok' && row.external_copy_status === 'copied');

    const removed = [];
    for (const row of candidates) {
      if (!fs.existsSync(row.file_path)) continue;
      const copy = row.external_copy_path && fs.existsSync(row.external_copy_path) ? verifyBackupFile(row.external_copy_path) : { ok: false };
      if (!copy.ok) continue;
      fs.rmSync(row.file_path, { force: true });
      removed.push(row.file_name);
    }
    if (removed.length > 0) {
      const user = await systemUser();
      await db.transaction((trx) => writeAudit(trx, {
        branchId: user.branch_id, user, action: 'backup_files_removed', module: 'backups', next: { removed, keepDays, minKeep },
      }));
    }
    return { removed: removed.length };
  }

  return { runBackup, retryExternalCopies, status, verifyStored, pruneOldBackups };
}

module.exports = { createBackupService, verifyBackupFile, fileStamp, mirrorPhotos };
