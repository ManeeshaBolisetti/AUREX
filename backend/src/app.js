const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

// Builds the Express app. The database is passed in so tests can use their own.
// If "staticDir" has a built website in it (index.html), the app also serves that website.
function createApp(db, { staticDir } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/health', async (req, res) => {
    try {
      const sqlite = await db.raw('select sqlite_version() as version');
      const journal = await db.raw('pragma journal_mode');
      const foreignKeys = await db.raw('pragma foreign_keys');

      res.json({
        status: 'ok',
        database: 'connected',
        sqliteVersion: sqlite[0].version,
        journalMode: journal[0].journal_mode,
        foreignKeys: foreignKeys[0].foreign_keys === 1,
        time: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Health check failed:', error.message);
      res.status(503).json({
        status: 'error',
        database: 'unavailable',
        time: new Date().toISOString(),
      });
    }
  });

  const indexFile = staticDir && path.join(staticDir, 'index.html');
  if (indexFile && fs.existsSync(indexFile)) {
    app.use(express.static(staticDir));
    // Any other page address in the browser gets the website itself.
    app.use((req, res, next) => {
      const wantsPage = (req.headers.accept || '').includes('text/html');
      if (req.method === 'GET' && wantsPage) {
        res.sendFile(indexFile);
      } else {
        next();
      }
    });
  }

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Never send internal error details to the client.
  app.use((error, req, res, next) => {
    console.error(error);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}

module.exports = { createApp };
