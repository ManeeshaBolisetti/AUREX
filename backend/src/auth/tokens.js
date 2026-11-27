const crypto = require('node:crypto');

// Session tokens and computer keys are long random codes. Only their SHA-256 fingerprint
// is saved in the database, so reading the database never reveals a working token.
function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

// Pairing codes are typed by a person, so they avoid look-alike characters (no 0, O, 1, I or L).
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

// Returns the code as shown to people, for example "K7P2-9XQM".
function newPairingCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

// Makes typed codes forgiving: lower case, spaces and dashes do not matter.
function normalizePairingCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashPairingCode(input) {
  return hashToken(normalizePairingCode(input));
}

module.exports = { newToken, hashToken, newPairingCode, normalizePairingCode, hashPairingCode, CODE_LENGTH };
