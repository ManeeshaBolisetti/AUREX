// Checks that a backup file is healthy, without changing anything.
// Run with: npm.cmd run backup:verify -- <path to a backup file>
const fs = require('node:fs');
const path = require('node:path');
const { verifyBackupFile } = require('../backup/backupService');

const file = process.argv[2];
if (!file) {
  console.error('Give the backup file to check, for example: npm.cmd run backup:verify -- ..\\backups\\shopmanager-<date>-<time>.sqlite');
  process.exit(1);
}

const fullPath = path.resolve(file);
if (!fs.existsSync(fullPath)) {
  console.error(`The backup file was not found: ${fullPath}`);
  console.error('The path is relative to the backend folder, so use ..\\backups\\<file name>. List the real names with: Get-ChildItem ..\\backups');
  process.exit(1);
}

const result = verifyBackupFile(fullPath);
if (result.ok) {
  console.log('The backup is healthy.');
} else {
  console.error(`The backup is NOT usable: ${result.problem}`);
  process.exit(1);
}
