const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// All the numbers that control logins, in one place.
const defaultAuthConfig = {
  // A shop computer is logged out after 8 hours without activity, and after 24 hours in total.
  computerIdleMs: 8 * HOUR,
  computerAbsoluteMs: 24 * HOUR,
  // A phone stays logged in for up to 30 days.
  mobileIdleMs: 30 * DAY,
  mobileAbsoluteMs: 30 * DAY,
  // The session's "last seen" time is saved at most this often, to avoid a database write on every request.
  touchEveryMs: MINUTE,
  // 10 wrong passwords in a row lock the username for 5 minutes.
  maxFailedAttempts: 10,
  lockMs: 5 * MINUTE,
  // A pairing code works once, for 10 minutes.
  pairingCodeMs: 10 * MINUTE,
  // Wrong pairing codes allowed per user in that time.
  maxPairingFailures: 5,
  minPasswordLength: 8,
  maxPasswordLength: 128,
  // Used by tests to control the time.
  clock: () => new Date(),
};

module.exports = { defaultAuthConfig };
