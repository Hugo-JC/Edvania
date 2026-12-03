import type { StoreSettings } from "../../../shared/catalog-inventory-schemas.ts";
import type { StoreRole } from "../../../shared/constants.ts";
import type { Permission } from "../../../shared/permissions.ts";

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  csrfToken: string;
  activeStoreId: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface StoreRecord {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  status: "active" | "archived";
  settings: StoreSettings;
  createdAt: string;
  updatedAt: string;
}

export type MembershipStatus = "active" | "revoked";

export interface StoreMembershipRecord {
  id: string;
  storeId: string;
  userId: string;
  role: StoreRole;
  status: MembershipStatus;
  createdAt: string;
  updatedAt: string;
}

export type InvitationStatus = "pending" | "accepted" | "revoked";

export interface StoreInvitationRecord {
  id: string;
  storeId: string;
  email: string;
  role: StoreRole;
  tokenHash: string;
  invitedByUserId: string;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
}

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface PlatformAdminRecord {
  userId: string;
  createdAt: string;
}

export interface AuthenticatedContext {
  user: PublicUser;
  session: SessionRecord;
}

export interface StoreAccessContext {
  store: StoreRecord;
  membership: StoreMembershipRecord;
  permissions: Permission[];
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedContext;
      storeContext?: StoreAccessContext;
    }
  }
}
