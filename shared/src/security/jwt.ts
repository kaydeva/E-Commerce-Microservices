import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { env } from '../config';
import { AppError } from '../utils/errors';
import type { RequestUser } from '../types/express';

const algorithm = 'HS256';

export interface TokenClaims {
  sub: string;
  email?: string;
  role?: string;
}

export function signAccessToken(claims: TokenClaims): string {
  const options: SignOptions = {
    algorithm,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn']
  };
  return jwt.sign(claims, env.JWT_SECRET, options);
}

export function verifyAccessToken(token: string): RequestUser {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: [algorithm],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE
    }) as JwtPayload;

    if (!payload.sub || typeof payload.sub !== 'string') {
      throw new AppError(401, 'Token missing subject', 'INVALID_TOKEN');
    }

    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role: typeof payload.role === 'string' ? payload.role : undefined
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, 'Invalid or expired token', 'INVALID_TOKEN');
  }
}

export function extractBearerToken(authorization: string | undefined): string {
  if (!authorization) throw new AppError(401, 'Missing Authorization header', 'MISSING_TOKEN');
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new AppError(401, 'Malformed Authorization header', 'MALFORMED_TOKEN');
  }
  return token;
}
