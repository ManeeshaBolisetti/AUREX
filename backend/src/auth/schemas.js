const { z } = require('zod');
const { HttpError } = require('../utils/httpError');

// Rules for what people type. They are used by the website routes and by the server commands,
// so a rule is written only once.

const usernameSchema = z
  .string({ error: 'Enter a username.' })
  .trim()
  .regex(/^[A-Za-z0-9._-]{3,30}$/, { error: 'The username must be 3 to 30 characters: letters, numbers, dot, dash or underscore.' });

const displayNameSchema = z
  .string({ error: 'Enter the person\'s name.' })
  .trim()
  .min(1, { error: 'Enter the person\'s name.' })
  .max(60, { error: 'The name is too long (60 characters at most).' });

function passwordSchema(config) {
  return z
    .string({ error: 'Enter a password.' })
    .min(config.minPasswordLength, { error: `The password must be at least ${config.minPasswordLength} characters.` })
    .max(config.maxPasswordLength, { error: `The password is too long (${config.maxPasswordLength} characters at most).` });
}

// Checks data with a rule. If it fails, throws a 400 error whose message is safe to show.
function parseOrThrow(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, result.error.issues[0].message);
  }
  return result.data;
}

// A real calendar date written like 2026-11-27 (2026-13-01 and 2026-02-30 are refused).
const dateTextSchema = z.string().trim().refine((text) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}, { error: 'The date must look like 2026-11-27.' });

module.exports = { usernameSchema, displayNameSchema, passwordSchema, dateTextSchema, parseOrThrow };
