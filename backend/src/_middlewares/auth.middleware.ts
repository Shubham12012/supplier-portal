import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { UserRole } from '../models/User.js';

export interface AuthUser {
  userId: string;
  role: UserRole;
  supplierId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// 1. Check Bearer JWT token and attach req.user
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token is required' });
    return;
  }

  const token = authHeader.split(' ')[1];
  try {
    const jwtSecret = process.env.JWT_SECRET || 'dev-local-secret-change-me';
    const decoded = jwt.verify(token, jwtSecret) as AuthUser;
    req.user = {
      userId: decoded.userId,
      role: decoded.role,
      supplierId: decoded.supplierId,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// 2. Check that the signed-in user has one of the allowed roles
export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden. Requires role: ${allowedRoles.join(' or ')}`,
      });
      return;
    }

    next();
  };
}

// 3. Central supplier isolation check:
//    buyer/manager can access any supplier; a supplier can only access its own supplierId.
export function canAccessSupplier(user: AuthUser, targetSupplierId: string): boolean {
  if (user.role === 'buyer' || user.role === 'manager') {
    return true;
  }
  return Boolean(user.supplierId) && user.supplierId === targetSupplierId;
}
