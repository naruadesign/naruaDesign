import { isAdminRole } from '@narua/shared';
import type { RequestHandler } from 'express';
import { HttpError } from '../../middleware/errors';

/**
 * Admin panel access: signed in (which for 2FA users means the code was entered), an admin
 * role, AND an authenticator app set up. Admins without one are told to set it up first.
 */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  const user = req.auth?.user;
  if (!user) return next(new HttpError(401, 'Please sign in to continue.'));
  if (!isAdminRole(user.role)) return next(new HttpError(403, 'Admins only.'));
  if (!user.totpEnabledAt) {
    return next(
      new HttpError(
        403,
        'Set up two-factor sign-in to use the admin panel.',
        undefined,
        'TWO_FACTOR_SETUP_REQUIRED',
      ),
    );
  }
  next();
};

/** Owner-only actions (managing the admin team). Use after requireAdmin. */
export const requireOwner: RequestHandler = (req, _res, next) => {
  if (req.auth?.user.role !== 'owner')
    return next(new HttpError(403, 'Only the owner can do this.'));
  next();
};
