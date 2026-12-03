// Saves a metal rate from the shop PC command line (the website and the phone have a Rates screen
// too, and are easier to use).
// Run with: npm.cmd run rate:add -- <username> <metal> <purity> <rupees per gram> [date]
// Example:  npm.cmd run rate:add -- priya gold 22K 7250.50
const { loadConfig } = require('../config/env');
const { createDatabase } = require('../config/database');
const { addRate } = require('../services/rates');
const { parseRupeesToPaise, formatPaise } = require('../utils/money');
const { HttpError } = require('../utils/httpError');
const { createPrompter } = require('./prompt');

function todayText() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.databaseFile);

  try {
    const prompter = createPrompter();
    const [username, metal, purity, rupees, date] = process.argv.slice(2);
    const name = (username || (await prompter.ask('Your username: '))).trim().toLowerCase();
    const person = await db('users').where({ username: name, is_system: 0, is_active: 1 }).first();
    if (!person) throw new HttpError(404, `No active account called "${name}" was found.`);

    const metalCode = metal || (await prompter.ask('Metal (gold or silver): ')).trim();
    const purityName = purity || (await prompter.ask('Purity (for example 22K or 925): ')).trim();
    const paise = parseRupeesToPaise(rupees || (await prompter.ask('Rate in rupees per gram (for example 7250.50): ')));
    if (paise === null || paise < 1) throw new HttpError(400, 'The rate must be a number with at most 2 decimal places, such as 7250.50.');

    await addRate(db, person, { metalCode, purity: purityName, ratePerGramPaise: paise, effectiveDate: date || todayText() });
    console.log(`Saved: ${metalCode.toUpperCase()} ${purityName} = Rs. ${formatPaise(paise)} per gram, dated ${date || todayText()}.`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof HttpError ? error.message : `Could not save the rate: ${error.message}`);
  process.exit(1);
});
