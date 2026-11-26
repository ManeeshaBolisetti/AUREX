const fs = require('node:fs');
const path = require('node:path');
const knex = require('knex');

// Opens the SQLite file through Knex. Every connection gets the safety settings
// our data rules require.
function createDatabase(databaseFile) {
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });

  return knex({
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
  });
}

module.exports = { createDatabase };
