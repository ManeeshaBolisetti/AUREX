const express = require('express');

// The dashboard figures. Any signed-in person can read them (computer or connected phone); there
// is nothing to change here and no profit figures.
function dashboardRoutes({ dashboard, middleware }) {
  const router = express.Router();

  router.get('/', middleware.requireLogin(), async (req, res) => {
    res.json(await dashboard.overview());
  });

  return router;
}

module.exports = { dashboardRoutes };
