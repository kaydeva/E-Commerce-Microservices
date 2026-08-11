import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { UnauthorizedError, ForbiddenError } from '../utils/errors';
import { extractBearerToken, verifyAccessToken } from './jwt';
import type { TokenClaims } from './jwt';

declare global {
  namespace Express {
    interface Request {
      user?: TokenClaims;
    }
  }
}

export function authenticate(): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      req.user = verifyAccessToken(token);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...roles: string[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role ?? '')) {
      next(new ForbiddenError('Insufficient permissions'));
      return;
    }
    next();
  };
}
