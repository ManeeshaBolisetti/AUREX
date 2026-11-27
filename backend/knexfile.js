// Used by the Knex command line (npm run migrate ...). Reads the same .env settings as the app.
const { loadConfig } = require('./src/config/env');
const { knexConfig } = require('./src/config/database');

module.exports = knexConfig(loadConfig().databaseFile);
