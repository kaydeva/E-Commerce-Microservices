export interface RequestUser {
  sub: string;
  email?: string;
  role?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: RequestUser;
      rawBody?: string;
    }
  }
}

export {};
