const { HttpError } = require('../utils/httpError');

function readBearerToken(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

// Builds the two checks used on routes.
//   requireLogin()           the person must be logged in
//   requireApprovedComputer  the person must be logged in AND using an approved computer
function createAuthMiddleware({ auth, devices }) {
  // "allowPasswordChange" lets a person who must change their password reach this route.
  function requireLogin({ allowPasswordChange = false } = {}) {
    return async (req, res, next) => {
      const found = await auth.authenticate(readBearerToken(req));
      if (!found) {
        throw new HttpError(401, 'Please sign in.', { code: 'SIGN_IN_REQUIRED' });
      }
      if (found.user.must_change_password === 1 && !allowPasswordChange) {
        throw new HttpError(403, 'You must choose a new password before you continue.', { code: 'PASSWORD_CHANGE_REQUIRED' });
      }

      const device = await devices.verifyKey(req.headers['x-device-key'], { ip: req.ip });
      req.auth = { user: found.user, session: found.session, device };
      next();
    };
  }

  // Use after requireLogin(). The backend decides this itself from the secret key: it does not
  // trust what the app says about what kind of device it is.
  function requireApprovedComputer(req, res, next) {
    if (!req.auth || !req.auth.device) {
      throw new HttpError(403, 'This can only be done on an approved shop computer.', { code: 'COMPUTER_NOT_APPROVED' });
    }
    next();
  }

  return { requireLogin, requireApprovedComputer };
}

module.exports = { createAuthMiddleware };
