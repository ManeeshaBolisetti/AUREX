// Makes a one-time code to approve a computer. Use this when no approved computer is available,
// for example after the shop PC was replaced.
// Run with: npm.cmd run device:code -- <username>
const { loadConfig } = require('../config/env');
const { createDatabase } = require('../config/database');
const { defaultAuthConfig } = require('../config/auth');
const { createDeviceService } = require('../auth/deviceService');
const { HttpError } = require('../utils/httpError');
const { createPrompter } = require('./prompt');

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.databaseFile);

  try {
    const username = (process.argv[2] || (await createPrompter().ask('Username of the person who will sign in on the new computer: '))).trim().toLowerCase();
    const person = await db('users').where({ username, is_system: 0, is_active: 1 }).first();
    if (!person) throw new HttpError(404, `No active account called "${username}" was found.`);

    const pairing = await createDeviceService(db, defaultAuthConfig).createPairingCode(person, { via: 'server command' });
    console.log('\nOn the computer you want to approve: open the website, sign in, and enter this code:\n');
    console.log(`    ${pairing.code}\n`);
    console.log('It works once and expires in 10 minutes.');
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof HttpError ? error.message : `Could not make a code: ${error.message}`);
  process.exit(1);
});
