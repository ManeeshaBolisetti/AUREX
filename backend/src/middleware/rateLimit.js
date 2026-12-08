const { HttpError } = require('../utils/httpError');

// Slows down repeated requests from one address, for example someone guessing passwords.
// It counts POST requests per address in a sliding window and answers "429 Too many requests"
// once "max" is reached. It lives in memory only: a restart clears it.
//
// Note on shared addresses: everyone in the shop shares one public address when the system is
// online, so the limit is generous. It stops guessing, not normal use.
function createRateLimiter({ max, windowMs, clock = () => new Date(), message = 'Too many attempts. Wait a few minutes and try again.' }) {
  const hits = new Map();

  return function rateLimit(req, res, next) {
    if (req.method !== 'POST') return next();
    const now = clock().getTime();
    const key = req.ip || 'unknown';
    const recent = (hits.get(key) || []).filter((time) => now - time < windowMs);

    if (recent.length >= max) {
      hits.set(key, recent);
      res.set('Retry-After', String(Math.ceil((recent[0] + windowMs - now) / 1000)));
      throw new HttpError(429, message, { code: 'TOO_MANY_REQUESTS' });
    }

    recent.push(now);
    hits.set(key, recent);
    // Forget addresses that have been quiet, so the list cannot grow without end.
    if (hits.size > 5000) {
      for (const [address, times] of hits) if (times.every((time) => now - time >= windowMs)) hits.delete(address);
    }
    return next();
  };
}

module.exports = { createRateLimiter };
