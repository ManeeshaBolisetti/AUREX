const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { startApp } = require('./helpers/app');
const { createBackupService, verifyBackupFile } = require('../src/backup/backupService');
const { createBackupScheduler, lastDueTime } = require('../src/backup/scheduler');
const { restoreBackup } = require('../src/backup/restore');
const { addRate } = require('../src/services/rates');

const quietLog = { log() {}, warn() {}, error() {} };

// An app with backup switched on, an approved computer, and one saved rate (so there is data
// to check after a restore).
async function backupApp(t, { externalDir } = {}) {
  const app = await startApp(t, { backup: { externalDir } });
  const user = await app.addUser({ username: 'priya' });
  const device = await app.addDevice();
  const token = await app.signIn('priya', user.password);
  const actor = await app.db('users').where({ id: user.id }).first();
  await addRate(app.db, actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  app.computer = { token, deviceKey: device.key };
  app.backupDir = path.join(app.folder, 'backups');
  return app;
}

const readRates = (file) => {
  const db = new Database(file, { readonly: true });
  try {
    return db.prepare('select rate_per_gram_paise as paise from metal_rates').all();
  } finally {
    db.close();
  }
};

test('a manual backup is made while the app runs, checked, copied to the external drive and recorded', async (t) => {
  const external = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shop-ext-'));
  t.after(() => fs.rmSync(external, { recursive: true, force: true }));
  const app = await backupApp(t, { externalDir: path.join(external, 'AurexBackups') });

  const answer = await app.api('POST', '/api/backups', app.computer);
  assert.equal(answer.status, 201);
  assert.equal(answer.body.status, 'completed');
  assert.equal(answer.body.externalCopy, 'copied');

  const file = path.join(app.backupDir, answer.body.fileName);
  assert.deepEqual(readRates(file), [{ paise: 725050 }], 'the backup holds the shop data');
  assert.equal(verifyBackupFile(file).ok, true);
  const copy = path.join(external, 'AurexBackups', answer.body.fileName);
  assert.deepEqual(fs.readFileSync(copy), fs.readFileSync(file), 'the external copy is identical');
  assert.deepEqual(fs.readdirSync(app.backupDir), [answer.body.fileName], 'only the finished backup is in the folder: no half-made or journal files');
  assert.deepEqual(fs.readdirSync(path.join(external, 'AurexBackups')), [answer.body.fileName]);

  const row = await app.db('backups_history').first();
  assert.equal(row.backup_type, 'manual');
  assert.equal(row.status, 'completed');
  assert.equal(row.verification_status, 'ok');
  assert.equal(row.external_copy_status, 'copied');
  assert.ok(row.size_bytes > 0);
  const audit = await app.db('audit_logs').where({ action: 'backup_created' }).first();
  assert.equal(audit.record_id, row.id);

  const status = await app.api('GET', '/api/backups', app.computer);
  assert.equal(status.body.history.length, 1);
  assert.deepEqual(status.body.alerts, []);
});

test('backups can only be started or listed from an approved computer', async (t) => {
  const app = await backupApp(t);
  const phoneOnly = { token: app.computer.token };

  assert.equal((await app.api('POST', '/api/backups', phoneOnly)).status, 403);
  assert.equal((await app.api('GET', '/api/backups', phoneOnly)).status, 403);
  assert.equal((await app.api('POST', '/api/backups')).status, 401);
  assert.equal(await app.db('backups_history').count({ n: '*' }).first().then((row) => row.n), 0);
});

test('an unplugged external drive is reported, and the copy is made once it is back', async (t) => {
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'shop-ext-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const drive = path.join(base, 'E-drive');
  const app = await backupApp(t, { externalDir: path.join(drive, 'AurexBackups') });

  const made = await app.api('POST', '/api/backups', app.computer);
  assert.equal(made.status, 201, 'the backup on the PC still succeeds');
  assert.equal(made.body.externalCopy, 'drive_missing');

  const status = await app.api('GET', '/api/backups', app.computer);
  assert.deepEqual(status.body.alerts.map((alert) => alert.code), ['EXTERNAL_COPY_MISSING']);
  assert.match(status.body.alerts[0].message, /external drive or folder was not found/);

  // Plug the drive in; the next check copies the waiting backup.
  fs.mkdirSync(drive);
  const service = createBackupService(app.db, { databaseFile: app.databaseFile, backupDir: app.backupDir, externalDir: path.join(drive, 'AurexBackups'), clock: app.clock });
  assert.equal(await service.retryExternalCopies(), 1);
  assert.ok(fs.existsSync(path.join(drive, 'AurexBackups', made.body.fileName)));
  const after = await app.api('GET', '/api/backups', app.computer);
  assert.deepEqual(after.body.alerts, []);
  assert.equal(after.body.history[0].externalCopy, 'copied');
});

test('without an external drive folder, staff are warned that backups stay on the PC', async (t) => {
  const app = await backupApp(t);
  await app.api('POST', '/api/backups', app.computer);

  const status = await app.api('GET', '/api/backups', app.computer);
  assert.equal(status.body.externalConfigured, false);
  assert.deepEqual(status.body.alerts.map((alert) => alert.code), ['EXTERNAL_NOT_SET']);
});

test('a failed backup is recorded and reported, and leaves no file behind', async (t) => {
  const app = await backupApp(t);
  const service = createBackupService(app.db, { databaseFile: path.join(app.folder, 'missing.sqlite'), backupDir: app.backupDir, clock: app.clock });

  const result = await service.runBackup({ type: 'manual' });
  assert.equal(result.status, 'failed');
  assert.deepEqual(fs.readdirSync(app.backupDir), []);
  const row = await app.db('backups_history').first();
  assert.equal(row.status, 'failed');
  assert.ok(row.error_message);
  assert.equal(await app.db('audit_logs').where({ action: 'backup_failed' }).count({ n: '*' }).first().then((r) => r.n), 1);
  assert.ok((await service.status()).alerts.some((alert) => alert.code === 'BACKUP_FAILED'));
});

test('verification refuses damaged, empty and unrelated files', async (t) => {
  const app = await backupApp(t);
  const made = await app.api('POST', '/api/backups', app.computer);
  const good = path.join(app.backupDir, made.body.fileName);
  assert.equal(verifyBackupFile(good).ok, true);

  const damaged = path.join(app.folder, 'damaged.sqlite');
  const bytes = fs.readFileSync(good);
  bytes.fill(0xff, 8192, 16384);
  fs.writeFileSync(damaged, bytes);
  assert.equal(verifyBackupFile(damaged).ok, false);

  const notDatabase = path.join(app.folder, 'notes.sqlite');
  fs.writeFileSync(notDatabase, 'this is not a database');
  assert.equal(verifyBackupFile(notDatabase).ok, false);

  const unrelated = path.join(app.folder, 'unrelated.sqlite');
  const other = new Database(unrelated);
  other.exec('create table t (a integer)');
  other.close();
  assert.match(verifyBackupFile(unrelated).problem, /does not look like a shop database/);
  assert.equal(verifyBackupFile(path.join(app.folder, 'nothing-here.sqlite')).ok, false);
});

test('restore: a backup becomes a working database, and a bad backup changes nothing', async (t) => {
  const app = await backupApp(t);
  const made = await app.api('POST', '/api/backups', app.computer);
  const backupFile = path.join(app.backupDir, made.body.fileName);

  // Test restore to a brand-new file.
  const fresh = path.join(app.folder, 'restored', 'fresh.sqlite');
  const result = await restoreBackup({ backupFile, targetFile: fresh, safetyDir: app.backupDir, clock: app.clock });
  assert.equal(result.safetyCopy, null);
  assert.deepEqual(readRates(fresh), [{ paise: 725050 }]);

  // Restore over an existing database: data added after the backup is gone, but kept in a safety copy.
  const live = path.join(app.folder, 'restored', 'live.sqlite');
  fs.copyFileSync(backupFile, live);
  const liveDb = new Database(live);
  liveDb.pragma('journal_mode = WAL');
  liveDb.prepare('update settings set value = ?, version = version + 1 where key = ?').run('CHANGED SHOP', 'shop_name');
  liveDb.close();

  const over = await restoreBackup({ backupFile, targetFile: live, safetyDir: app.backupDir, clock: app.clock });
  const readName = (file) => {
    const db = new Database(file, { readonly: true });
    try { return db.prepare("select value from settings where key = 'shop_name'").get().value; } finally { db.close(); }
  };
  assert.equal(readName(live), 'AUREX');
  assert.equal(readName(over.safetyCopy), 'CHANGED SHOP');

  // A damaged backup is refused before anything is touched.
  const damaged = path.join(app.folder, 'damaged.sqlite');
  fs.writeFileSync(damaged, 'garbage');
  const before = fs.readFileSync(live);
  await assert.rejects(restoreBackup({ backupFile: damaged, targetFile: live, safetyDir: app.backupDir }), /cannot be used/);
  await assert.rejects(restoreBackup({ backupFile: path.join(app.folder, 'none.sqlite'), targetFile: live, safetyDir: app.backupDir }), /not found/);
  assert.deepEqual(fs.readFileSync(live), before);
});

test('the daily backup runs once a day after its time, and catches up after the PC was off', async (t) => {
  const app = await backupApp(t);
  const clock = { now: new Date(2026, 10, 27, 1, 0) };
  const service = createBackupService(app.db, { databaseFile: app.databaseFile, backupDir: app.backupDir, clock: () => new Date(clock.now) });
  const scheduler = createBackupScheduler({ service, db: app.db, time: '02:00', clock: () => new Date(clock.now), log: quietLog });
  const automatic = () => app.db('backups_history').where({ backup_type: 'automatic', status: 'completed' }).count({ n: '*' }).first().then((row) => row.n);

  // 01:00: yesterday's 02:00 was the last due time, and there is no backup since, so it runs.
  assert.equal((await scheduler.check()).status, 'completed');
  assert.equal(await automatic(), 1);

  clock.now = new Date(2026, 10, 27, 1, 30);
  assert.equal(await scheduler.check(), null, 'already done for this period');
  clock.now = new Date(2026, 10, 27, 2, 5);
  assert.equal((await scheduler.check()).status, 'completed', '02:00 has passed: today\'s backup is due');
  clock.now = new Date(2026, 10, 27, 23, 0);
  assert.equal(await scheduler.check(), null);
  assert.equal(await automatic(), 2);

  // The PC was off for two days: one backup is made as soon as the app starts again.
  clock.now = new Date(2026, 10, 30, 9, 0);
  assert.equal((await scheduler.check()).status, 'completed');
  assert.equal(await scheduler.check(), null);
  assert.equal(await automatic(), 3);

  const audit = await app.db('audit_logs').where({ action: 'backup_created' });
  assert.equal(audit.length, 3);
  assert.ok(audit.every((row) => row.user_name === 'System'), 'automatic backups are recorded as the system user');
});

test('after a failed daily backup the app waits before trying again', async (t) => {
  const app = await backupApp(t);
  const clock = { now: new Date(2026, 10, 27, 3, 0) };
  const broken = createBackupService(app.db, { databaseFile: path.join(app.folder, 'missing.sqlite'), backupDir: app.backupDir, clock: () => new Date(clock.now) });
  const scheduler = createBackupScheduler({ service: broken, db: app.db, time: '02:00', clock: () => new Date(clock.now), log: quietLog });

  assert.equal((await scheduler.check()).status, 'failed');
  clock.now = new Date(2026, 10, 27, 3, 20);
  assert.equal(await scheduler.check(), null, 'too soon to try again');
  clock.now = new Date(2026, 10, 27, 4, 5);
  assert.equal((await scheduler.check()).status, 'failed', 'tries again after an hour');
});

test('the due time is today\'s backup time, or yesterday\'s if it has not come yet', () => {
  assert.deepEqual(lastDueTime(new Date(2026, 10, 27, 3, 0), '02:00'), new Date(2026, 10, 27, 2, 0));
  assert.deepEqual(lastDueTime(new Date(2026, 10, 27, 1, 59), '02:00'), new Date(2026, 10, 26, 2, 0));
  assert.deepEqual(lastDueTime(new Date(2026, 10, 27, 2, 0), '02:00'), new Date(2026, 10, 27, 2, 0));
});
