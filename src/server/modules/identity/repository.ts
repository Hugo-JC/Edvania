import crypto from "node:crypto";
import type { StoreRole } from "../../../shared/constants.ts";
import type {
  MembershipStatus,
  PasswordResetRecord,
  PlatformAdminRecord,
  SessionRecord,
  StoreInvitationRecord,
  StoreMembershipRecord,
  UserRecord,
} from "./types.ts";

export interface IdentityRepository {
  findUserById(id: string): Promise<UserRecord | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  createUser(input: {
    email: string;
    displayName: string;
    passwordHash: string;
  }): Promise<UserRecord>;
  updateUserPassword(userId: string, passwordHash: string): Promise<void>;
  createPasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<PasswordResetRecord>;
  findPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<PasswordResetRecord | null>;
  markPasswordResetUsed(id: string, usedAt: string): Promise<void>;
  isPlatformAdmin(userId: string): Promise<boolean>;
}

export interface SessionRepository {
  create(input: {
    userId: string;
    csrfToken: string;
    activeStoreId: string | null;
    expiresAt: string;
  }): Promise<SessionRecord>;
  findById(id: string): Promise<SessionRecord | null>;
  updateActiveStore(
    sessionId: string,
    activeStoreId: string | null,
  ): Promise<void>;
  clearActiveStoreForUser(userId: string, storeId: string): Promise<void>;
  deleteById(id: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<void>;
}

export interface MembershipRepository {
  findActive(
    userId: string,
    storeId: string,
  ): Promise<StoreMembershipRecord | null>;
  findAny(
    userId: string,
    storeId: string,
  ): Promise<StoreMembershipRecord | null>;
  listActiveByUser(userId: string): Promise<StoreMembershipRecord[]>;
  listByStore(storeId: string): Promise<StoreMembershipRecord[]>;
  createOrReactivate(input: {
    storeId: string;
    userId: string;
    role: StoreRole;
  }): Promise<StoreMembershipRecord>;
  updateRole(
    storeId: string,
    userId: string,
    role: StoreRole,
  ): Promise<StoreMembershipRecord | null>;
  updateStatus(
    storeId: string,
    userId: string,
    status: MembershipStatus,
  ): Promise<StoreMembershipRecord | null>;
  createInvitation(input: {
    storeId: string;
    email: string;
    role: StoreRole;
    tokenHash: string;
    invitedByUserId: string;
    expiresAt: string;
  }): Promise<StoreInvitationRecord>;
  findInvitationById(id: string): Promise<StoreInvitationRecord | null>;
  findInvitationByTokenHash(
    tokenHash: string,
  ): Promise<StoreInvitationRecord | null>;
  listPendingInvitationsByEmail(
    email: string,
  ): Promise<StoreInvitationRecord[]>;
  listInvitationsByStore(storeId: string): Promise<StoreInvitationRecord[]>;
  markInvitationAccepted(id: string): Promise<void>;
}

export class InMemoryIdentityRepository implements IdentityRepository {
  private readonly users = new Map<string, UserRecord>();
  private readonly resets = new Map<string, PasswordResetRecord>();
  private readonly platformAdmins = new Map<string, PlatformAdminRecord>();

  async findUserById(id: string): Promise<UserRecord | null> {
    const user = this.users.get(id);
    return user ? { ...user } : null;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === normalized) {
        return { ...user };
      }
    }
    return null;
  }

  async createUser(input: {
    email: string;
    displayName: string;
    passwordHash: string;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    const record: UserRecord = {
      id: crypto.randomUUID(),
      email: input.email.trim().toLowerCase(),
      displayName: input.displayName.trim(),
      passwordHash: input.passwordHash,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(record.id, record);
    return { ...record };
  }

  async updateUserPassword(
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    const existing = this.users.get(userId);
    if (!existing) {
      return;
    }
    this.users.set(userId, {
      ...existing,
      passwordHash,
      updatedAt: new Date().toISOString(),
    });
  }

  async createPasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<PasswordResetRecord> {
    const record: PasswordResetRecord = {
      id: crypto.randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.resets.set(record.id, record);
    return { ...record };
  }

  async findPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<PasswordResetRecord | null> {
    for (const record of this.resets.values()) {
      if (record.tokenHash === tokenHash) {
        return { ...record };
      }
    }
    return null;
  }

  async markPasswordResetUsed(id: string, usedAt: string): Promise<void> {
    const existing = this.resets.get(id);
    if (!existing) {
      return;
    }
    this.resets.set(id, { ...existing, usedAt });
  }

  async isPlatformAdmin(userId: string): Promise<boolean> {
    return this.platformAdmins.has(userId);
  }
}

export class InMemorySessionRepository implements SessionRepository {
  private readonly sessions = new Map<string, SessionRecord>();

  async create(input: {
    userId: string;
    csrfToken: string;
    activeStoreId: string | null;
    expiresAt: string;
  }): Promise<SessionRecord> {
    const record: SessionRecord = {
      id: crypto.randomBytes(32).toString("hex"),
      userId: input.userId,
      csrfToken: input.csrfToken,
      activeStoreId: input.activeStoreId,
      expiresAt: input.expiresAt,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(record.id, record);
    return { ...record };
  }

  async findById(id: string): Promise<SessionRecord | null> {
    const record = this.sessions.get(id);
    return record ? { ...record } : null;
  }

  async updateActiveStore(
    sessionId: string,
    activeStoreId: string | null,
  ): Promise<void> {
    const existing = this.sessions.get(sessionId);
    if (!existing) {
      return;
    }
    this.sessions.set(sessionId, { ...existing, activeStoreId });
  }

  async clearActiveStoreForUser(
    userId: string,
    storeId: string,
  ): Promise<void> {
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.userId === userId && session.activeStoreId === storeId) {
        this.sessions.set(sessionId, { ...session, activeStoreId: null });
      }
    }
  }

  async deleteById(id: string): Promise<void> {
    this.sessions.delete(id);
  }

  async deleteAllForUser(userId: string): Promise<void> {
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.userId === userId) {
        this.sessions.delete(sessionId);
      }
    }
  }
}

export class InMemoryMembershipRepository implements MembershipRepository {
  private readonly memberships = new Map<string, StoreMembershipRecord>();
  private readonly invitations = new Map<string, StoreInvitationRecord>();

  private key(userId: string, storeId: string): string {
    return `${userId}:${storeId}`;
  }

  async findActive(
    userId: string,
    storeId: string,
  ): Promise<StoreMembershipRecord | null> {
    const record = this.memberships.get(this.key(userId, storeId));
    if (record?.status !== "active") {
      return null;
    }
    return { ...record };
  }

  async findAny(
    userId: string,
    storeId: string,
  ): Promise<StoreMembershipRecord | null> {
    const record = this.memberships.get(this.key(userId, storeId));
    return record ? { ...record } : null;
  }

  async listActiveByUser(userId: string): Promise<StoreMembershipRecord[]> {
    const list: StoreMembershipRecord[] = [];
    for (const record of this.memberships.values()) {
      if (record.userId === userId && record.status === "active") {
        list.push({ ...record });
      }
    }
    return list;
  }

  async listByStore(storeId: string): Promise<StoreMembershipRecord[]> {
    const list: StoreMembershipRecord[] = [];
    for (const record of this.memberships.values()) {
      if (record.storeId === storeId && record.status === "active") {
        list.push({ ...record });
      }
    }
    return list;
  }

  async createOrReactivate(input: {
    storeId: string;
    userId: string;
    role: StoreRole;
  }): Promise<StoreMembershipRecord> {
    const now = new Date().toISOString();
    const mapKey = this.key(input.userId, input.storeId);
    const existing = this.memberships.get(mapKey);
    const record: StoreMembershipRecord = existing
      ? {
          ...existing,
          role: input.role,
          status: "active",
          updatedAt: now,
        }
      : {
          id: crypto.randomUUID(),
          storeId: input.storeId,
          userId: input.userId,
          role: input.role,
          status: "active",
          createdAt: now,
          updatedAt: now,
        };
    this.memberships.set(mapKey, record);
    return { ...record };
  }

  async updateRole(
    storeId: string,
    userId: string,
    role: StoreRole,
  ): Promise<StoreMembershipRecord | null> {
    const mapKey = this.key(userId, storeId);
    const existing = this.memberships.get(mapKey);
    if (existing?.status !== "active") {
      return null;
    }
    const updated: StoreMembershipRecord = {
      ...existing,
      role,
      updatedAt: new Date().toISOString(),
    };
    this.memberships.set(mapKey, updated);
    return { ...updated };
  }

  async updateStatus(
    storeId: string,
    userId: string,
    status: MembershipStatus,
  ): Promise<StoreMembershipRecord | null> {
    const mapKey = this.key(userId, storeId);
    const existing = this.memberships.get(mapKey);
    if (!existing) {
      return null;
    }
    const updated: StoreMembershipRecord = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.memberships.set(mapKey, updated);
    return { ...updated };
  }

  async createInvitation(input: {
    storeId: string;
    email: string;
    role: StoreRole;
    tokenHash: string;
    invitedByUserId: string;
    expiresAt: string;
  }): Promise<StoreInvitationRecord> {
    const record: StoreInvitationRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      email: input.email.trim().toLowerCase(),
      role: input.role,
      tokenHash: input.tokenHash,
      invitedByUserId: input.invitedByUserId,
      status: "pending",
      expiresAt: input.expiresAt,
      createdAt: new Date().toISOString(),
    };
    this.invitations.set(record.id, record);
    return { ...record };
  }

  async findInvitationById(id: string): Promise<StoreInvitationRecord | null> {
    const record = this.invitations.get(id);
    return record ? { ...record } : null;
  }

  async findInvitationByTokenHash(
    tokenHash: string,
  ): Promise<StoreInvitationRecord | null> {
    for (const record of this.invitations.values()) {
      if (record.tokenHash === tokenHash) {
        return { ...record };
      }
    }
    return null;
  }

  async listPendingInvitationsByEmail(
    email: string,
  ): Promise<StoreInvitationRecord[]> {
    const normalized = email.trim().toLowerCase();
    const now = Date.now();
    const result: StoreInvitationRecord[] = [];
    for (const record of this.invitations.values()) {
      if (
        record.email === normalized &&
        record.status === "pending" &&
        Date.parse(record.expiresAt) > now
      ) {
        result.push({ ...record });
      }
    }
    return result;
  }

  async listInvitationsByStore(
    storeId: string,
  ): Promise<StoreInvitationRecord[]> {
    const result: StoreInvitationRecord[] = [];
    for (const record of this.invitations.values()) {
      if (record.storeId === storeId && record.status === "pending") {
        result.push({ ...record });
      }
    }
    return result;
  }

  async markInvitationAccepted(id: string): Promise<void> {
    const existing = this.invitations.get(id);
    if (!existing) {
      return;
    }
    this.invitations.set(id, { ...existing, status: "accepted" });
  }
}
