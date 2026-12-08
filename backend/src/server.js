const { loadConfig, projectRoot } = require('./config/env');
const path = require('node:path');
const { createDatabase } = require('./config/database');
const { createApp } = require('./app');
const { createBackupScheduler } = require('./backup/scheduler');
const { createOllamaClient } = require('./services/chat/ollama');

const config = loadConfig();
const db = createDatabase(config.databaseFile);
// The built computer website (made by "npm run build" in the computer folder).
const llm = createOllamaClient({ url: config.ollamaUrl, model: config.ollamaModel, timeoutMs: config.ollamaTimeoutMs });
const app = createApp(db, {
  staticDir: path.join(projectRoot, 'computer', 'dist'),
  photoDir: config.photoDir,
  ai: { llm },
  backup: { databaseFile: config.databaseFile, backupDir: config.backupDir, externalDir: config.backupExternalDir, keepDays: config.backupKeepDays },
});
const scheduler = createBackupScheduler({ service: app.locals.backups, db, time: config.backupTime });

// 0.0.0.0 lets other devices on the shop Wi-Fi reach the backend later.
const server = app.listen(config.port, '0.0.0.0', (error) => {
  // Express 5 sends start-up problems (such as "port already in use") to this function.
  if (error) {
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${config.port} is already in use. Is the backend already running?`);
    } else {
      console.error('Could not start the backend:', error.message);
    }
    db.destroy().finally(() => process.exit(1));
    return;
  }

  console.log(`Backend running on http://localhost:${config.port}`);
  console.log(`Database file: ${config.databaseFile}`);
  console.log(`Daily backup: ${config.backupTime} to ${config.backupDir}${config.backupExternalDir ? `, then copied to ${config.backupExternalDir}` : ' (no external drive folder set)'}`);
  scheduler.start();
  // Load the AI model in the background so the first question is quick. Fine if Ollama is off.
  llm.warmUp().then((loaded) => console.log(loaded ? `AI assistant ready (model ${config.ollamaModel}).` : 'AI assistant is off (Ollama is not running or the model is not installed). The rest of the system works normally.'));
});

// Close the database cleanly when the server is stopped (Ctrl+C).
function shutdown() {
  scheduler.stop();
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
