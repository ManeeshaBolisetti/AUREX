// Prints every table in the database with its number of rows, so you can see what exists.
// Run with: npm.cmd run db:tables
const { loadConfig } = require('../config/env');
const { createDatabase } = require('../config/database');

async function main() {
  const config = loadConfig();
  const db = createDatabase(config.databaseFile);

  try {
    const tables = await db.raw(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name"
    );
    console.log(`Database: ${config.databaseFile}`);
    console.log(`Tables: ${tables.length}\n`);

    for (const { name } of tables) {
      const [{ total }] = await db.raw(`select count(*) as total from \`${name}\``);
      console.log(`${name.padEnd(28)} ${String(total).padStart(4)} rows`);
    }

    const triggers = await db.raw("select count(*) as total from sqlite_master where type = 'trigger'");
    const views = await db.raw("select name from sqlite_master where type = 'view'");
    console.log(`\nProtection rules (triggers): ${triggers[0].total}`);
    console.log(`Views: ${views.map((view) => view.name).join(', ') || 'none'}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error('Could not read the database:', error.message);
  process.exit(1);
});
