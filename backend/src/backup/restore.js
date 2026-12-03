const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { verifyBackupFile, fileStamp, mirrorPhotos } = require('./backupService');

// Puts a backup file in place as the database. The shop backend must be stopped first, because
// only one program may write to the database file.
//
// "targetFile" can be the live database or a new file (a test restore that touches nothing real).
// If the target already exists, a safety copy of it is saved in "safetyDir" first.
// With "photosFrom" and "photosTo", item photos that are missing from "photosTo" are copied back
// from the backup's photos folder (existing photos are never overwritten or deleted).
async function restoreBackup({ backupFile, targetFile, safetyDir, photosFrom, photosTo, clock = () => new Date() }) {
  if (!fs.existsSync(backupFile)) throw new Error(`The backup file was not found: ${backupFile}`);
  const check = verifyBackupFile(backupFile);
  if (!check.ok) throw new Error(`This backup cannot be used: ${check.problem}`);

  let safetyCopy = null;
  if (fs.existsSync(targetFile)) {
    fs.mkdirSync(safetyDir, { recursive: true });
    safetyCopy = path.join(safetyDir, `before-restore-${fileStamp(clock())}.sqlite`);
    const current = new Database(targetFile, { fileMustExist: true });
    try {
      await current.backup(safetyCopy);
    } finally {
      current.close();
    }
  }

  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  const staging = `${targetFile}.restoring`;
  fs.copyFileSync(backupFile, staging);
  // Leftover journal files belong to the old database and must not be applied to the new one.
  fs.rmSync(`${targetFile}-wal`, { force: true });
  fs.rmSync(`${targetFile}-shm`, { force: true });
  fs.renameSync(staging, targetFile);

  const restored = verifyBackupFile(targetFile);
  if (!restored.ok) throw new Error(`The restored database failed its check: ${restored.problem}`);
  const photos = photosFrom && photosTo ? mirrorPhotos(photosFrom, photosTo, { overwrite: false }) : null;
  return { targetFile, safetyCopy, photos };
}

module.exports = { restoreBackup };
