/**
 * Mint a JWT for local development / e2e tests.
 *
 * Usage:
 *   npm run token -- <userId> <email> [role]
 *   npm run token -- user-00000000-0000-0000-0000-000000000001 ada@example.com admin
 */
import 'dotenv/config';
import jwt from 'jsonwebtoken';

const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) {
  console.error('JWT_SECRET is not set (or too short) in .env');
  process.exit(1);
}

const [, , sub = `user-${crypto.randomUUID()}`, email = 'dev@commerce.local', role = 'user'] = process.argv;

const token = jwt.sign(
  { email, role },
  secret,
  {
    algorithm: 'HS256',
    subject: sub,
    issuer: process.env.JWT_ISSUER ?? 'commerce',
    audience: process.env.JWT_AUDIENCE ?? 'commerce-api',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '15m'
  }
);

console.log(token);
