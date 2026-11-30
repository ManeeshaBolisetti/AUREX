// Makes an empty pool of bulk metal, so the safe stock change rules can be tried before the
// Phase 8 stock screens exist.
// Run with: npm.cmd run pool:add -- <username> "<pool name>" <metal> <purity>
// Example:  npm.cmd run pool:add -- priya "Gold 22K bulk" gold 22K
const { loadConfig } = require('../config/env');
const { createDatabase } = require('../config/database');
const { createStockService } = require('../services/stock');
const { HttpError } = require('../utils/httpError');
const { createPrompter } = require('./prompt');

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.databaseFile);

  try {
    const prompter = createPrompter();
    const [username, poolName, metal, purity] = process.argv.slice(2);
    const name = (username || (await prompter.ask('Your username: '))).trim().toLowerCase();
    const person = await db('users').where({ username: name, is_system: 0, is_active: 1 }).first();
    if (!person) throw new HttpError(404, `No active account called "${name}" was found.`);

    const pool = (poolName || (await prompter.ask('Pool name: '))).trim();
    const metalCode = metal || (await prompter.ask('Metal (gold or silver): ')).trim();
    const purityName = purity || (await prompter.ask('Purity (for example 22K or 925): ')).trim();
    if (!pool) throw new HttpError(400, 'Enter a pool name.');

    const { id } = await createStockService(db).createPool(person, { name: pool, metalCode, purity: purityName });
    console.log(`Created the empty pool "${pool}" (id ${id}).`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof HttpError ? error.message : `Could not create the pool: ${error.message}`);
  process.exit(1);
});
