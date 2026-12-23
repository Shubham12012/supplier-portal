export type UserRole = 'buyer' | 'manager' | 'supplier';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  supplierId?: string;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}
