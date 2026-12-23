import type { NextFunction, Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { resolveTenantForUser } from '../tenants/resolve.js';
import { SESSION_COOKIE, findLiveSession } from './session.js';

/**
 * Authenticates the session cookie and resolves tenant identity server-side
 * from membership. Expired/revoked/unknown sessions all get the same 401.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const session = await findLiveSession(req.cookies?.[SESSION_COOKIE] as string | undefined);
    if (!session) throw unauthorized();
    const resolved = await resolveTenantForUser(session.userId);
    if (!resolved) throw unauthorized();
    req.auth = {
      userId: session.userId,
      tenantId: resolved.tenant.id,
      role: resolved.role,
      sessionId: session.id,
    };
    next();
  } catch (err) {
    next(err);
  }
}
