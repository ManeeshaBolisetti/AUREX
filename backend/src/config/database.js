const fs = require('node:fs');
const path = require('node:path');
const knex = require('knex');

// Knex settings. Every connection gets the safety settings our data rules require.
// The migration commands (knexfile.js) and the running app both use this.
function knexConfig(databaseFile) {
  return {
    client: 'better-sqlite3',
    connection: { filename: databaseFile },
    useNullAsDefault: true,
    pool: {
      afterCreate(connection, done) {
        // WAL lets readers work while one write happens.
        connection.pragma('journal_mode = WAL');
        // SQLite ignores foreign keys unless this is switched on for each connection.
        connection.pragma('foreign_keys = ON');
        // Wait briefly instead of failing if the file is busy.
        connection.pragma('busy_timeout = 5000');
        done(null, connection);
      },
    },
    migrations: { directory: path.resolve(__dirname, '..', '..', 'migrations') },
    seeds: { directory: path.resolve(__dirname, '..', '..', 'seeds') },
  };
}

// Opens the SQLite file through Knex.
function createDatabase(databaseFile) {
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });
  return knex(knexConfig(databaseFile));
}

module.exports = { createDatabase, knexConfig };
