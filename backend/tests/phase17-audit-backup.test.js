const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startApp } = require('./helpers/app');
const { createBackupService, verifyBackupFile } = require('../src/backup/backupService');
const { restoreBackup } = require('../src/backup/restore');
const { createDatabase } = require('../src/config/database');
const { createApp } = require('../src/app');
const { addRate } = require('../src/services/rates');

const tempFolder = (t, prefix) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
};

async function setup(t, { backup } = {}) {
  const app = await startApp(t, { backup: backup || {} });
  const priya = await app.addUser({ username: 'priya', displayName: 'Priya Sharma' });
  const rohan = await app.addUser({ username: 'rohan', displayName: 'Rohan Das' });
  const device = await app.addDevice();
  app.computer = { token: await app.signIn('priya', priya.password), deviceKey: device.key };
  app.phone = { token: await app.signIn('rohan', rohan.password) };
  app.actor = await app.db('users').where({ id: priya.id }).first();
  app.backupDir = path.join(app.folder, 'backups');
  app.priya = priya;
  app.rohan = rohan;
  return app;
}

const serviceFor = (app, options = {}) => createBackupService(app.db, { databaseFile: app.databaseFile, backupDir: app.backupDir, clock: app.clock, ...options });

test('the audit history is computer-only and read-only', async (t) => {
  const app = await setup(t);
  assert.equal((await app.api('GET', '/api/audit')).status, 401);
  assert.equal((await app.api('GET', '/api/audit', app.phone)).status, 403);
  assert.equal((await app.api('GET', '/api/audit', { token: app.computer.token })).status, 403, 'a login without an approved computer is refused');
  assert.equal((await app.api('GET', '/api/audit', app.computer)).status, 200);

  await addRate(app.db, app.actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  const row = await app.db('audit_logs').first();
  await assert.rejects(app.db('audit_logs').where({ id: row.id }).update({ action: 'changed' }));
  await assert.rejects(app.db('audit_logs').where({ id: row.id }).del());
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await app.api(method, '/api/audit', { ...app.computer, body: {} })).status, 404, `${method} is not offered`);
  }
});

test('audit entries can be filtered by module, action, person, date and text, and paged', async (t) => {
  const app = await setup(t);
  // audit_logs refuses updates, so the dates are set when each row is inserted.
  const insert = (user, action, module, createdAt, previous, next) => app.db('audit_logs').insert({
    ...app.base(), created_by: user.id, user_id: user.id, user_name: user.display_name, action, module, created_at: createdAt,
    previous_values: previous ? JSON.stringify(previous) : null, new_values: next ? JSON.stringify(next) : null,
  });

  const priya = await app.db('users').where({ username: 'priya' }).first();
  const rohan = await app.db('users').where({ username: 'rohan' }).first();
  const noon = (day) => new Date(2026, 10, day, 12, 0, 0).toISOString();
  await insert(priya, 'rate_added', 'rates', noon(25), null, { ratePaise: 725050 });
  await insert(rohan, 'stock_adjusted', 'stock', noon(26), { weightMg: 5000 }, { weightMg: 4000 });
  await insert(priya, 'invoice_issued', 'invoices', noon(27), null, { total: 100 });
  await insert(priya, 'invoice_cancelled', 'invoices', noon(28));

  const all = await app.api('GET', '/api/audit?limit=2', app.computer);
  assert.equal(all.status, 200);
  assert.equal(all.body.entries.length, 2);
  assert.ok(all.body.total >= 4);
  assert.ok(all.body.entries[0].at >= all.body.entries[1].at, 'newest first');

  const byModule = await app.api('GET', '/api/audit?module=invoices', app.computer);
  assert.deepEqual(byModule.body.entries.map((entry) => entry.action), ['invoice_cancelled', 'invoice_issued']);

  const byAction = await app.api('GET', '/api/audit?action=stock_adjusted', app.computer);
  assert.equal(byAction.body.entries.length, 1);
  assert.deepEqual(byAction.body.entries[0].previous, { weightMg: 5000 });
  assert.deepEqual(byAction.body.entries[0].next, { weightMg: 4000 });
  assert.equal(byAction.body.entries[0].userName, 'Rohan Das');

  const byUser = await app.api('GET', `/api/audit?userId=${rohan.id}`, app.computer);
  assert.ok(byUser.body.entries.every((entry) => entry.userId === rohan.id));

  const oneDay = await app.api('GET', '/api/audit?from=2026-11-26&to=2026-11-26', app.computer);
  assert.deepEqual(oneDay.body.entries.map((entry) => entry.action), ['stock_adjusted'], 'a day includes the whole day on the PC clock');

  const search = await app.api('GET', '/api/audit?search=cancel', app.computer);
  assert.deepEqual(search.body.entries.map((entry) => entry.action), ['invoice_cancelled']);
  assert.equal((await app.api('GET', '/api/audit?search=%25', app.computer)).body.entries.length, 0, 'a percent sign is text, not a wildcard');

  const page2 = await app.api('GET', '/api/audit?limit=2&offset=2', app.computer);
  assert.equal(page2.body.entries.length, 2);
  assert.notEqual(page2.body.entries[0].id, all.body.entries[0].id);

  assert.equal((await app.api('GET', '/api/audit?from=2026-13-01', app.computer)).status, 400);
  assert.equal((await app.api('GET', '/api/audit?limit=9999', app.computer)).status, 400);

  const choices = await app.api('GET', '/api/audit/choices', app.computer);
  assert.ok(choices.body.modules.includes('invoices') && choices.body.modules.includes('stock'));
  assert.ok(choices.body.users.some((user) => user.name === 'Rohan Das'));
});

test('a stored backup can be checked again, and damage to either copy is reported', async (t) => {
  const base = tempFolder(t, 'shop-ext-');
  const externalDir = path.join(base, 'AurexBackups');
  const app = await setup(t, { backup: { externalDir } });
  const made = await app.api('POST', '/api/backups', app.computer);
  assert.equal(made.body.externalCopy, 'copied');

  const good = await app.api('POST', `/api/backups/${made.body.id}/verify`, app.computer);
  assert.equal(good.status, 200);
  assert.deepEqual({ ok: good.body.ok, local: good.body.local, external: good.body.external }, { ok: true, local: 'ok', external: 'ok' });
  assert.equal((await app.db('audit_logs').where({ action: 'backup_verified' }).first()).record_id, made.body.id);

  // Damage the copy on the external drive.
  const copy = path.join(externalDir, made.body.fileName);
  const bytes = fs.readFileSync(copy);
  bytes.fill(0xff, 8192, 16384);
  fs.writeFileSync(copy, bytes);
  const bad = await app.api('POST', `/api/backups/${made.body.id}/verify`, app.computer);
  assert.equal(bad.body.ok, false);
  assert.equal(bad.body.external, 'failed');
  assert.match(bad.body.problems[0], /external drive is not healthy/);
  const status = await app.api('GET', '/api/backups', app.computer);
  assert.ok(status.body.alerts.some((alert) => alert.code === 'BACKUP_NOT_VALID' && alert.level === 'error'));
  assert.equal(status.body.history[0].verification, 'failed');

  // The copy on the drive disappears.
  fs.rmSync(copy);
  const gone = await app.api('POST', `/api/backups/${made.body.id}/verify`, app.computer);
  assert.equal(gone.body.external, 'missing');

  assert.equal((await app.api('POST', '/api/backups/not-an-id/verify', app.computer)).status, 400);
  assert.equal((await app.api('POST', '/api/backups/11111111-1111-4111-8111-111111111111/verify', app.computer)).status, 404);
  assert.equal((await app.api('POST', `/api/backups/${made.body.id}/verify`, app.phone)).status, 403);
});

test('external-copy failures raise error alerts, and the alert goes once the copy is made', async (t) => {
  const base = tempFolder(t, 'shop-ext-');
  const app = await setup(t);

  // The drive is missing.
  const unplugged = serviceFor(app, { externalDir: path.join(base, 'E-drive', 'AurexBackups') });
  const first = await unplugged.runBackup({ type: 'manual' });
  assert.equal(first.externalCopy, 'drive_missing');
  let alerts = (await unplugged.status()).alerts;
  assert.deepEqual(alerts.map((alert) => [alert.code, alert.level]), [['EXTERNAL_COPY_MISSING', 'error']]);

  // The drive is there but the folder cannot be made (a file is in the way).
  fs.writeFileSync(path.join(base, 'blocked'), 'a file, not a folder');
  const blocked = serviceFor(app, { externalDir: path.join(base, 'blocked', 'AurexBackups') });
  app.advance(app.MINUTE);
  const second = await blocked.runBackup({ type: 'manual' });
  assert.equal(second.externalCopy, 'failed');
  alerts = (await blocked.status()).alerts;
  assert.equal(alerts[0].code, 'EXTERNAL_COPY_MISSING');
  assert.match(alerts[0].message, /Copy to the external drive failed/);

  // Plug the drive in and retry: both waiting backups reach it, the alert is gone.
  fs.mkdirSync(path.join(base, 'E-drive'));
  assert.equal(await unplugged.retryExternalCopies(), 2);
  assert.deepEqual((await unplugged.status()).alerts, []);
});

test('old local backups are removed only when verified, copied to the drive and not among the newest', async (t) => {
  const base = tempFolder(t, 'shop-ext-');
  const externalDir = path.join(base, 'AurexBackups');
  const app = await setup(t);
  const service = serviceFor(app, { externalDir, keepDays: 7, minKeep: 2 });

  const names = [];
  for (let day = 0; day < 6; day += 1) {
    names.push((await service.runBackup({ type: 'automatic' })).fileName);
    app.advance(app.DAY * 5);
  }
  // Backups 0..5 are 30, 25, 20, 15, 10 and 5 days old.
  const rows = await app.db('backups_history').orderBy('created_at');
  await app.db('backups_history').where({ id: rows[1].id }).update({ external_copy_status: 'failed', version: app.db.raw('version + 1'), updated_at: app.clock().toISOString() });

  const result = await service.pruneOldBackups();
  const onPc = fs.readdirSync(app.backupDir);
  assert.equal(result.removed, 3);
  assert.ok(!onPc.includes(names[0]) && !onPc.includes(names[2]) && !onPc.includes(names[3]), 'old, verified and copied backups are removed');
  assert.ok(onPc.includes(names[1]), 'a backup that never reached the drive is kept');
  assert.ok(onPc.includes(names[4]) && onPc.includes(names[5]), 'the newest are kept');
  assert.ok(names.every((name) => fs.existsSync(path.join(externalDir, name))), 'every copy on the drive is untouched');
  assert.equal((await app.db('backups_history').count({ n: '*' }).first()).n, 6, 'history rows stay');
  assert.ok(await app.db('audit_logs').where({ action: 'backup_files_removed' }).first());

  // Without an external drive nothing is ever removed.
  assert.deepEqual(await serviceFor(app, { keepDays: 7, minKeep: 2 }).pruneOldBackups(), { removed: 0 });
  // A damaged drive copy protects the local file.
  fs.writeFileSync(path.join(externalDir, names[4]), 'broken');
  app.advance(app.DAY * 40);
  await service.pruneOldBackups();
  assert.ok(fs.existsSync(path.join(app.backupDir, names[4])), 'no verified copy, so the local file stays');
});

test('item photos are backed up next to the database and can be restored', async (t) => {
  const base = tempFolder(t, 'shop-ext-');
  const externalDir = path.join(base, 'AurexBackups');
  const app = await setup(t);
  const photoDir = path.join(app.folder, 'photos');
  fs.mkdirSync(photoDir);
  fs.writeFileSync(path.join(photoDir, 'a.jpg'), 'photo-a');
  fs.writeFileSync(path.join(photoDir, 'b.jpg'), 'photo-b');
  const service = serviceFor(app, { externalDir, photoDir });

  const made = await service.runBackup({ type: 'manual' });
  assert.deepEqual(made.photos, { copied: 2, failed: 0, externalCopied: 2 });
  assert.equal(fs.readFileSync(path.join(app.backupDir, 'photos', 'a.jpg'), 'utf8'), 'photo-a');
  assert.equal(fs.readFileSync(path.join(externalDir, 'photos', 'b.jpg'), 'utf8'), 'photo-b');

  app.advance(app.MINUTE);
  fs.writeFileSync(path.join(photoDir, 'c.jpg'), 'photo-c');
  assert.equal((await service.runBackup({ type: 'manual' })).photos.copied, 1, 'only new photos are copied');

  // The PC is replaced: restore into an empty photo folder.
  const newPhotos = path.join(base, 'new-photos');
  const result = await restoreBackup({
    backupFile: path.join(app.backupDir, made.fileName), targetFile: path.join(base, 'new.sqlite'), safetyDir: base,
    photosFrom: path.join(externalDir, 'photos'), photosTo: newPhotos,
  });
  assert.equal(result.photos.copied, 3);
  assert.equal(fs.readFileSync(path.join(newPhotos, 'c.jpg'), 'utf8'), 'photo-c');

  // A restore never overwrites a photo that is already there.
  fs.writeFileSync(path.join(newPhotos, 'a.jpg'), 'newer');
  await restoreBackup({ backupFile: path.join(app.backupDir, made.fileName), targetFile: path.join(base, 'new2.sqlite'), safetyDir: base, photosFrom: path.join(externalDir, 'photos'), photosTo: newPhotos });
  assert.equal(fs.readFileSync(path.join(newPhotos, 'a.jpg'), 'utf8'), 'newer');
});

test('two backups asked at the same moment both succeed and use different files', async (t) => {
  const app = await setup(t);
  const service = serviceFor(app);
  const results = await Promise.all([service.runBackup({ type: 'manual' }), service.runBackup({ type: 'manual' }), service.runBackup({ type: 'automatic' })]);

  assert.deepEqual(results.map((result) => result.status), ['completed', 'completed', 'completed']);
  assert.equal(new Set(results.map((result) => result.fileName)).size, 3, 'three different file names');
  assert.deepEqual(fs.readdirSync(app.backupDir).sort(), results.map((result) => result.fileName).sort(), 'no half-made files are left');
  assert.ok(results.every((result) => verifyBackupFile(result.filePath).ok));
});

test('restore drill: a backup restored onto a brand-new database runs the shop again', async (t) => {
  const base = tempFolder(t, 'shop-restore-');
  const externalDir = path.join(base, 'AurexBackups');
  const app = await setup(t, { backup: { externalDir } });

  await addRate(app.db, app.actor, { metalCode: 'gold', purity: '22K', ratePerGramPaise: 725050, effectiveDate: '2026-11-27' });
  const customer = await app.addCustomer({ name: 'Anita Rao' });
  await app.addItem({ name: 'Drill ring', purchase_cost_paise: 3000000 });
  const before = {
    audit: await app.db('audit_logs').orderBy('created_at').orderByRaw('rowid').select('id', 'action', 'new_values'),
    customers: await app.db('customers').select('id', 'name'),
    items: await app.db('items').select('id', 'item_code', 'purchase_cost_paise'),
    rates: await app.db('metal_rates').select('id', 'rate_per_gram_paise'),
  };

  const made = await app.api('POST', '/api/backups', app.computer);
  assert.equal(made.body.externalCopy, 'copied');

  // A brand-new PC: nothing is there except the copy from the external drive.
  const newPc = path.join(base, 'new-pc', 'shopmanager.sqlite');
  const result = await restoreBackup({ backupFile: path.join(externalDir, made.body.fileName), targetFile: newPc, safetyDir: path.join(base, 'safety') });
  assert.equal(result.safetyCopy, null);
  assert.equal(verifyBackupFile(newPc).ok, true);

  const restored = createDatabase(newPc);
  let server;
  try {
    // Same records, nothing lost.
    assert.deepEqual(await restored('customers').select('id', 'name'), before.customers);
    assert.deepEqual(await restored('items').select('id', 'item_code', 'purchase_cost_paise'), before.items);
    assert.deepEqual(await restored('metal_rates').select('id', 'rate_per_gram_paise'), before.rates);
    assert.deepEqual(await restored('audit_logs').orderBy('created_at').orderByRaw('rowid').select('id', 'action', 'new_values'), before.audit, 'the audit history is complete');

    // The database design is complete: all migrations are recorded, and the safety triggers still work.
    const [, pending] = await restored.migrate.list();
    assert.equal(pending.length, 0, 'no migration is missing');
    await assert.rejects(restored('audit_logs').where({ id: before.audit[0].id }).update({ action: 'x' }));
    await assert.rejects(restored('customers').where({ id: customer.id }).del());
    assert.equal((await restored.raw('pragma foreign_keys'))[0].foreign_keys, 1);

    // The app starts on it and the same staff can sign in.
    server = createApp(restored).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const login = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'priya', password: app.priya.password }),
    });
    assert.equal(login.status, 200);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await restored.destroy();
  }
});
