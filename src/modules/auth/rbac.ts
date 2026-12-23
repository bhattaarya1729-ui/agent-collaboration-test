import type { NextFunction, Request, Response } from 'express';
import { forbidden } from '../../lib/errors.js';

export type Role = 'OWNER' | 'ADMIN' | 'STAFF';

/**
 * RBAC permission matrix (Stage 2, enforced server-side; documented in
 * docs/api-contract.md). Role comes from the session membership — never
 * from the client. Authenticated-but-not-allowed → 403 FORBIDDEN.
 * (Cross-tenant resources still return 404, never 403.)
 *
 * | Capability                              | OWNER | ADMIN | STAFF |
 * |-----------------------------------------|-------|-------|-------|
 * | Read store / products                   |  ✅   |  ✅   |  ✅   |
 * | Slug availability check                 |  ✅   |  ✅   |  ✅   |
 * | Create / update products                |  ✅   |  ✅   |  ✅   |
 * | Delete products                         |  ✅   |  ✅   |  ❌   |
 * | Create store / update store settings    |  ✅   |  ✅   |  ❌   |
 * | List invitations                        |  ✅   |  ✅   |  ❌   |
 * | Create / revoke invitations             |  ✅   |  ❌   |  ❌   |
 */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth || !roles.includes(req.auth.role as Role)) {
      next(forbidden());
      return;
    }
    next();
  };
}
