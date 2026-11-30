const express = require('express');
const { latestRates } = require('../services/rates');

// Rates for the phone's offline cache. Any signed-in person may read them (phone or computer).
function rateRoutes({ db, middleware, clock }) {
  const router = express.Router();

  router.get('/latest', middleware.requireLogin(), async (req, res) => {
    res.json({ rates: await latestRates(db), fetchedAt: clock().toISOString() });
  });

  return router;
}

module.exports = { rateRoutes };
