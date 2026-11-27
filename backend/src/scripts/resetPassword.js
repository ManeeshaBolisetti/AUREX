// Sets a new temporary password for someone who forgot theirs. They must choose their own
// password when they next sign in. Use this on the shop PC if nobody can sign in.
// Run with: npm.cmd run user:reset-password -- <username>
const { loadConfig } = require('../config/env');
const { createDatabase } = require('../config/database');
const { defaultAuthConfig } = require('../config/auth');
const { createUserService } = require('../auth/userService');
const { HttpError } = require('../utils/httpError');
const { createPrompter } = require('./prompt');

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.databaseFile);
  const prompter = createPrompter();

  try {
    const username = (process.argv[2] || (await prompter.ask('Username to reset: '))).trim().toLowerCase();
    const person = await db('users').where({ username, is_system: 0 }).first();
    if (!person) throw new HttpError(404, `No account called "${username}" was found.`);

    const password = await prompter.askHidden('New temporary password (it is not shown): ');
    const again = await prompter.askHidden('Type it again: ');
    if (password !== again) throw new HttpError(400, 'The two passwords are not the same. Nothing was changed.');

    // The "system" user does this, so the audit history shows it was done on the server.
    const system = await db('users').where({ is_system: 1 }).first();
    await createUserService(db, defaultAuthConfig).resetPassword(system, person.id, password);
    if (person.is_active !== 1) {
      await createUserService(db, defaultAuthConfig).setActive(system, person.id, true);
    }
    console.log(`\nDone. ${person.username} can sign in with the new password and must then choose their own.`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof HttpError ? error.message : `Could not reset the password: ${error.message}`);
  process.exit(1);
});
