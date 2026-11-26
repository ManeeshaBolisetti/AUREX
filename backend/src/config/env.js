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

  return { port, databaseFile };
}

module.exports = { loadConfig, projectRoot };
