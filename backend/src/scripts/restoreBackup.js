// Restores a backup file.
//
//   Test restore (touches nothing real; recommended):
//     npm.cmd run backup:restore -- <backup file> --to <new database file>
//   Real restore (replaces the shop database; stop the backend first):
//     npm.cmd run backup:restore -- <backup file>
const path = require('node:path');
const { loadConfig } = require('../config/env');
const { restoreBackup } = require('../backup/restore');
const { createPrompter } = require('./prompt');

// True if a backend answers on the shop port, meaning it is still running.
async function backendIsRunning(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const config = loadConfig();
  const args = process.argv.slice(2);
  const toIndex = args.indexOf('--to');
  const toFile = toIndex >= 0 ? args[toIndex + 1] : null;
  const backupFile = args.find((arg, index) => !arg.startsWith('--') && (toIndex < 0 || index !== toIndex + 1));

  if (!backupFile || (toIndex >= 0 && !toFile)) {
    console.error('Usage: npm.cmd run backup:restore -- <backup file> [--to <new database file>]');
    process.exit(1);
  }

  const targetFile = toFile ? path.resolve(toFile) : config.databaseFile;
  if (!toFile) {
    if (await backendIsRunning(config.port)) {
      console.error(`The backend is still running on port ${config.port}. Stop it first (Ctrl+C in its window), then run this again.`);
      process.exit(1);
    }
    console.log(`This will REPLACE the shop database:\n  ${targetFile}\nwith the backup:\n  ${path.resolve(backupFile)}\nA safety copy of the current database is saved first.`);
    const answer = await createPrompter().ask('Type RESTORE and press Enter to continue: ');
    if (answer.trim() !== 'RESTORE') {
      console.log('Cancelled. Nothing was changed.');
      return;
    }
  }

  const photosFrom = args.includes('--photos-from') ? path.resolve(args[args.indexOf('--photos-from') + 1]) : path.join(config.backupDir, 'photos');
  const result = await restoreBackup({
    backupFile: path.resolve(backupFile), targetFile, safetyDir: config.backupDir,
    photosFrom: toFile ? null : photosFrom, photosTo: toFile ? null : config.photoDir,
  });
  console.log(`Restored and checked: ${result.targetFile}`);
  if (result.safetyCopy) console.log(`Safety copy of the previous database: ${result.safetyCopy}`);
  if (result.photos) console.log(`Item photos copied back: ${result.photos.copied}${result.photos.failed ? ` (${result.photos.failed} failed)` : ''}`);
}

main().catch((error) => {
  console.error(`Restore failed: ${error.message}`);
  process.exit(1);
});
