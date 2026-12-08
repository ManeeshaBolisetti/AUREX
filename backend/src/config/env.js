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

  // Where item photos are saved (one file per item). Not part of the SQLite backup: copy this
  // folder too (Phase 17 adds it to the backup).
  const photoDir = path.resolve(projectRoot, env.PHOTO_DIR || 'database/photos');

  // The time of day (24-hour, PC clock) when the daily backup is due.
  const backupTime = env.BACKUP_TIME || '02:00';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(backupTime)) {
    throw new Error(`BACKUP_TIME must look like 02:00 (got "${env.BACKUP_TIME}")`);
  }

  // Local backup files older than this many days may be removed once a verified copy is on the
  // external drive (the newest 10 are always kept).
  const backupKeepDays = Number(env.BACKUP_KEEP_DAYS || 30);
  if (!Number.isInteger(backupKeepDays) || backupKeepDays < 7) {
    throw new Error(`BACKUP_KEEP_DAYS must be a whole number of 7 or more (got "${env.BACKUP_KEEP_DAYS}")`);
  }

  // The AI assistant runs on Ollama on this same PC. Keep the address on this PC (127.0.0.1) so
  // shop data is never sent to another computer.
  const ollamaUrl = env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const ollamaModel = env.OLLAMA_MODEL || 'qwen2.5:3b';
  const ollamaTimeoutMs = Number(env.OLLAMA_TIMEOUT_SECONDS || 120) * 1000;
  if (!Number.isFinite(ollamaTimeoutMs) || ollamaTimeoutMs < 5000) {
    throw new Error(`OLLAMA_TIMEOUT_SECONDS must be a number of 5 or more (got "${env.OLLAMA_TIMEOUT_SECONDS}")`);
  }

  return { port, databaseFile, backupDir, backupExternalDir, backupTime, backupKeepDays, photoDir, ollamaUrl, ollamaModel, ollamaTimeoutMs };
}

module.exports = { loadConfig, projectRoot };
