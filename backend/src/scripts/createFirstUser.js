// Creates the very first account and a code to approve this shop computer.
// Run with: npm.cmd run setup:first-user
const { loadConfig } = require('../config/env');
const { createDatabase } = require('../config/database');
const { defaultAuthConfig } = require('../config/auth');
const { createUserService } = require('../auth/userService');
const { createDeviceService } = require('../auth/deviceService');
const { HttpError } = require('../utils/httpError');
const { createPrompter } = require('./prompt');

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.databaseFile);
  const prompter = createPrompter();

  try {
    await db.migrate.latest();
    const existing = await db('users').where({ is_system: 0 }).count({ total: '*' }).first();
    if (existing.total > 0) {
      console.log('An account already exists, so this command does nothing.');
      console.log('To add staff, sign in on an approved computer and use the Staff page.');
      console.log('If someone forgot a password and nobody can sign in, run: npm.cmd run user:reset-password -- <username>');
      return;
    }

    console.log('Create the first account for AUREX. This person can then add everyone else.\n');
    const username = (await prompter.ask('Username (for example priya): ')).trim();
    const displayName = (await prompter.ask('Full name: ')).trim();
    const password = await prompter.askHidden(`Password (at least ${defaultAuthConfig.minPasswordLength} characters; it is not shown): `);
    const again = await prompter.askHidden('Type the password again: ');
    if (password !== again) throw new HttpError(400, 'The two passwords are not the same. Nothing was created.');

    const system = await db('users').where({ is_system: 1 }).first();
    const users = createUserService(db, defaultAuthConfig);
    const created = await users.create(system, { username, displayName, password }, { mustChangePassword: false });

    // A code to approve the browser on this computer. It works once, for 10 minutes.
    const person = await db('users').where({ id: created.id }).first();
    const devices = createDeviceService(db, defaultAuthConfig);
    const pairing = await devices.createPairingCode(person, { via: 'server command' });

    console.log(`\nDone. The account "${created.username}" was created.\n`);
    console.log('Next: start the backend (npm.cmd start), open http://localhost:3000, sign in,');
    console.log('and enter this code to approve this computer:\n');
    console.log(`    ${pairing.code}\n`);
    console.log('The code works once and expires in 10 minutes. To get a new one: npm.cmd run device:code -- ' + created.username);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof HttpError ? error.message : `Could not create the account: ${error.message}`);
  process.exit(1);
});
