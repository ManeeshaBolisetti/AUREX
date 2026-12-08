const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { defaultAuthConfig } = require('./config/auth');
const { createAuthService } = require('./auth/authService');
const { createUserService } = require('./auth/userService');
const { createDeviceService } = require('./auth/deviceService');
const { createAuthMiddleware } = require('./middleware/auth');
const { authRoutes } = require('./routes/auth');
const { userRoutes } = require('./routes/users');
const { deviceRoutes } = require('./routes/devices');
const { rateRoutes } = require('./routes/rates');
const { stockRoutes } = require('./routes/stock');
const { itemRoutes, categoryRoutes } = require('./routes/items');
const { customerRoutes } = require('./routes/customers');
const { invoiceRoutes, estimateRoutes } = require('./routes/invoices');
const { paymentRoutes } = require('./routes/payments');
const { supplierRoutes } = require('./routes/suppliers');
const { oldGoldRoutes } = require('./routes/oldGold');
const { orderRoutes } = require('./routes/orders');
const { expenseRoutes, reportRoutes } = require('./routes/expenses');
const { dashboardRoutes } = require('./routes/dashboard');
const { backupRoutes } = require('./routes/backups');
const { auditRoutes } = require('./routes/audit');
const { chatRoutes } = require('./routes/chat');
const { createAuditHistoryService } = require('./services/auditHistory');
const { createStockService } = require('./services/stock');
const { createItemService } = require('./services/items');
const { createCustomerService } = require('./services/customers');
const { createInvoiceService } = require('./services/invoices');
const { createEstimateService } = require('./services/estimates');
const { createPaymentService } = require('./services/payments');
const { createSupplierService } = require('./services/suppliers');
const { createOldGoldService } = require('./services/oldGold');
const { createOrderService } = require('./services/orders');
const { createExpenseService } = require('./services/expenses');
const { createReportService } = require('./services/reports');
const { createReportTableService } = require('./services/reportTables');
const { createDashboardService } = require('./services/dashboard');
const { createBackupService } = require('./backup/backupService');
const { createOllamaClient } = require('./services/chat/ollama');
const { createTools } = require('./services/chat/tools');
const { createChatService } = require('./services/chat/chat');
const { HttpError } = require('./utils/httpError');

// Builds the Express app. The database is passed in so tests can use their own.
// If "staticDir" has a built website in it (index.html), the app also serves that website.
// "auth" can override the login settings in config/auth.js (tests use this).
// "backup" holds { databaseFile, backupDir, externalDir }. It switches on the backup routes and
// returns the backup service as app.locals.backups, which server.js uses for the daily backup.
// "photoDir" is the folder where item photos are saved.
// "ai" can hold { llm }: the AI model client (tests pass a fake one; the real one talks to Ollama).
function createApp(db, { staticDir, auth: authOverrides, backup, photoDir, ai } = {}) {
  const app = express();
  app.disable('x-powered-by');

  const config = { ...defaultAuthConfig, ...authOverrides };
  const auth = createAuthService(db, config);
  const users = createUserService(db, config);
  const devices = createDeviceService(db, config);
  const middleware = createAuthMiddleware({ auth, devices });
  const stock = createStockService(db, { clock: config.clock });
  const items = createItemService(db, { clock: config.clock, photoDir });
  const customers = createCustomerService(db, { clock: config.clock });
  const invoices = createInvoiceService(db, { clock: config.clock, stock, items });
  const estimates = createEstimateService(db, { clock: config.clock });
  const payments = createPaymentService(db, { clock: config.clock });
  const suppliers = createSupplierService(db, { clock: config.clock });
  const oldGold = createOldGoldService(db, { clock: config.clock, stock, payments });
  const orders = createOrderService(db, { clock: config.clock });
  const expenses = createExpenseService(db, { clock: config.clock });
  const reports = createReportService(db, { clock: config.clock });
  const auditHistory = createAuditHistoryService(db);
  const reportTables = createReportTableService(db, { reports, payments, stock, audit: auditHistory, clock: config.clock });
  const dashboard = createDashboardService(db, { stock, payments, oldGold, clock: config.clock });

  const llm = (ai && ai.llm) || createOllamaClient();
  const chat = createChatService({
    llm, db, clock: config.clock,
    tools: createTools({ db, stock, items, customers, payments, oldGold, orders, reports, clock: config.clock }),
  });

  // Basic browser protections, and no saving of API answers (they can contain private data).
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  // Requests are small, except the item photo upload: that route checks the sign-in first and
  // then reads its own, larger body.
  const smallJson = express.json({ limit: '100kb' });
  app.use((req, res, next) => (req.method === 'POST' && /^\/api\/items\/[^/]+\/photo$/.test(req.path) ? next() : smallJson(req, res, next)));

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

  app.use('/api/auth', authRoutes({ auth, devices, config, middleware }));
  app.use('/api/users', userRoutes({ users, middleware }));
  app.use('/api/devices', deviceRoutes({ devices, middleware }));
  app.use('/api/rates', rateRoutes({ db, middleware, clock: config.clock }));
  app.use('/api/stock', stockRoutes({ stock, middleware }));
  app.use('/api/items', itemRoutes({ items, middleware }));
  app.use('/api/categories', categoryRoutes({ items, middleware }));
  app.use('/api/customers', customerRoutes({ customers, middleware }));
  app.use('/api/invoices', invoiceRoutes({ db, invoices, middleware }));
  app.use('/api/estimates', estimateRoutes({ estimates, middleware }));
  app.use('/api/payments', paymentRoutes({ payments, middleware }));
  app.use('/api/suppliers', supplierRoutes({ suppliers, middleware }));
  app.use('/api/old-gold', oldGoldRoutes({ oldGold, middleware }));
  app.use('/api/orders', orderRoutes({ orders, middleware }));
  app.use('/api/expenses', expenseRoutes({ expenses, middleware }));
  app.use('/api/reports', reportRoutes({ reports, tables: reportTables, db, middleware }));
  app.use('/api/dashboard', dashboardRoutes({ dashboard, middleware }));
  if (backup) {
    const backups = createBackupService(db, { photoDir, ...backup, clock: config.clock });
    app.locals.backups = backups;
    app.use('/api/backups', backupRoutes({ backups, middleware }));
  }
  app.use('/api/audit', auditRoutes({ audit: auditHistory, middleware }));
  app.use('/api/chat', chatRoutes({ chat, llm, middleware, clock: config.clock }));

  const indexFile = staticDir && path.join(staticDir, 'index.html');
  if (indexFile && fs.existsSync(indexFile)) {
    app.use(express.static(staticDir));
    // Any other page address in the browser gets the website itself (but never for /api/ addresses).
    app.use((req, res, next) => {
      const wantsPage = (req.headers.accept || '').includes('text/html');
      if (req.method === 'GET' && wantsPage && !req.path.startsWith('/api/')) {
        res.sendFile(indexFile);
      } else {
        next();
      }
    });
  }

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Known problems get their own message and status. Anything else is logged here and the
  // client only sees a general message, never internal details.
  app.use((error, req, res, next) => {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message, ...error.extra });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'The request was not valid JSON.' });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The request is too large.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}

module.exports = { createApp };
