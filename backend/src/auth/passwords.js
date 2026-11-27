const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);

// scrypt is a slow, memory-hungry way to scramble a password, so guessing passwords from a stolen
// database is very expensive. It is built into Node.js, so nothing extra is installed.
// N, r and p control how slow it is. They are saved with every hash, so they can be raised later
// without breaking old passwords.
const PARAMS = { N: 32768, r: 8, p: 1 };
const KEY_LENGTH = 64;
const MAX_MEMORY = 128 * 1024 * 1024;

// A password is saved as: scrypt$N$r$p$salt$hash
async function hashPassword(password, params = PARAMS) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH, { ...params, maxmem: MAX_MEMORY });
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !hash) return false;

  const expected = Buffer.from(hash, 'base64');
  const params = { N: Number(n), r: Number(r), p: Number(p), maxmem: MAX_MEMORY };
  let actual;
  try {
    actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, params);
  } catch {
    return false;
  }
  // timingSafeEqual takes the same time however many characters match.
  return crypto.timingSafeEqual(actual, expected);
}

// Used when the username does not exist, so the answer takes as long as a real check and
// an attacker cannot tell which usernames exist from the response time.
let decoyHash;
async function verifyAgainstDecoy(password) {
  if (!decoyHash) decoyHash = hashPassword(crypto.randomBytes(24).toString('hex'));
  await verifyPassword(password, await decoyHash);
}

module.exports = { hashPassword, verifyPassword, verifyAgainstDecoy };
