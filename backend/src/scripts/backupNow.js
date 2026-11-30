// Makes a backup right now, from the shop PC. The backend may be running or stopped.
// Run with: npm.cmd run backup:now
const { loadConfig } = require('../config/env');
const { createDatabase } = require('../config/database');
const { createBackupService } = require('../backup/backupService');

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.databaseFile);

  try {
    const backups = createBackupService(db, { databaseFile: config.databaseFile, backupDir: config.backupDir, externalDir: config.backupExternalDir });
    const result = await backups.runBackup({ type: 'manual' });
    if (result.status !== 'completed') {
      console.error(`The backup failed: ${result.error}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Backup saved and checked: ${result.filePath}`);
    if (result.externalCopy === 'copied') console.log('Copied to the external drive and checked.');
    else if (result.externalCopy === 'not_attempted') console.log('WARNING: no external drive folder is set (BACKUP_EXTERNAL_DIR in backend\\.env), so this backup is on the PC only.');
    else {
      console.log(`WARNING: not copied to the external drive. ${result.externalCopyProblem}`);
      process.exitCode = 2;
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(`Could not make a backup: ${error.message}`);
  process.exit(1);
});
