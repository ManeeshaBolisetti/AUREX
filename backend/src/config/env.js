const path = require('node:path');

// The "shopify" folder, two levels above backend/src.
const projectRoot = path.resolve(__dirname, '..', '..', '..');

function loadConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number from 1 to 65535 (got "${env.PORT}")`);
  }

  const databaseFile = path.resolve(
    projectRoot,
    env.DATABASE_FILE || 'database/shopmanager.sqlite'
  );

  // Where backups are saved. BACKUP_EXTERNAL_DIR is a folder on the external drive (for example
  // E:\AurexBackups). When it is empty, backups stay on the PC only.
  const backupDir = path.resolve(projectRoot, env.BACKUP_DIR || 'backups');
  const backupExternalDir = env.BACKUP_EXTERNAL_DIR ? path.resolve(projectRoot, env.BACKUP_EXTERNAL_DIR) : null;

  // The time of day (24-hour, PC clock) when the daily backup is due.
  const backupTime = env.BACKUP_TIME || '02:00';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(backupTime)) {
    throw new Error(`BACKUP_TIME must look like 02:00 (got "${env.BACKUP_TIME}")`);
  }

  return { port, databaseFile, backupDir, backupExternalDir, backupTime };
}

module.exports = { loadConfig, projectRoot };
