import type { RequestUser } from '../types/express';
export interface TokenClaims {
    sub: string;
    email?: string;
    role?: string;
}
export declare function signAccessToken(claims: TokenClaims): string;
export declare function verifyAccessToken(token: string): RequestUser;
export declare function extractBearerToken(authorization: string | undefined): string;
