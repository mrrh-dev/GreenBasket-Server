import type { Request, RequestHandler } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from '../config/env.js';
import { User, type Role } from '../models/User.js';
import { HttpError } from '../utils/http.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const authUrl = env.BETTER_AUTH_URL.replace(/\/+$/, '');
const jwks = createRemoteJWKSet(new URL(`${authUrl}/api/auth/jwks`));

/** Requires a signed-in, active user and, if roles are given, one of those roles. */
export function requireAuth(...roles: Role[]): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer '))
      throw new HttpError(401, 'Please log in');
    const token = header.slice(7).trim();
    if (!token) throw new HttpError(401, 'Please log in');

    let sub: string | undefined;
    try {
      const { payload } = await jwtVerify(token, jwks, {
        issuer: authUrl,
        audience: authUrl,
      });
      sub = typeof payload.sub === 'string' ? payload.sub : undefined;
    } catch {
      throw new HttpError(401, 'Your session has expired. Please log in again');
    }
    if (!sub || !/^[a-f\d]{24}$/i.test(sub))
      throw new HttpError(401, 'Please log in');

    // The role and active status always come from the database, never from the token.
    const user = await User.findById(sub);
    if (!user) throw new HttpError(401, 'Please log in');
    if (user.isActive === false)
      throw new HttpError(403, 'This account has been deactivated');
    if (roles.length && !roles.includes(user.role)) {
      throw new HttpError(403, 'You do not have access to this');
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    next();
  };
}

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, 'Please log in');
  return req.user;
}
