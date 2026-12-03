import type { StoreSettings } from "../../../shared/catalog-inventory-schemas.ts";
import type { StoreRole } from "../../../shared/constants.ts";
import {
  getPermissionsForRole,
  type Permission,
} from "../../../shared/permissions.ts";
import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import type { StoreRepository } from "../stores/repository.ts";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from "./password.ts";
import type {
  IdentityRepository,
  MembershipRepository,
  SessionRepository,
} from "./repository.ts";
import type { PublicUser, SessionRecord, UserRecord } from "./types.ts";

export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const RESET_TTL_MS = 15 * 60 * 1000; // 15 minutes

export interface PasswordResetNotification {
  userId: string;
  email: string;
  token: string;
  expiresAt: string;
}

export interface StoreSummaryWithRole {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  settings: StoreSettings;
  role: StoreRole;
  permissions: Permission[];
}

export interface AuthSessionPayload {
  user: PublicUser;
  csrfToken: string;
  activeStoreId: string | null;
  activeStore: StoreSummaryWithRole | null;
  stores: StoreSummaryWithRole[];
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAt: user.createdAt,
  };
}

export class IdentityService {
  constructor(
    private readonly identityRepo: IdentityRepository,
    private readonly sessionRepo: SessionRepository,
    private readonly membershipRepo: MembershipRepository,
    private readonly storeRepo: StoreRepository,
    private readonly audit: AuditService,
    private readonly onPasswordReset?: (
      notification: PasswordResetNotification,
    ) => Promise<void> | void,
  ) {}

  async register(input: {
    email: string;
    password: string;
    displayName: string;
  }): Promise<{ payload: AuthSessionPayload; session: SessionRecord }> {
    const existing = await this.identityRepo.findUserByEmail(input.email);
    if (existing) {
      throw new AppError(
        "Já existe uma conta registada com este email.",
        409,
        "EMAIL_ALREADY_REGISTERED",
      );
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.identityRepo.createUser({
      email: input.email,
      displayName: input.displayName,
      passwordHash,
    });

    const session = await this.createSessionForUser(user.id, null);

    await this.audit.record({
      actorUserId: user.id,
      action: "auth.registered",
      targetType: "user",
      targetId: user.id,
    });

    const payload = await this.buildSessionPayload(user, session);
    return { payload, session };
  }

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ payload: AuthSessionPayload; session: SessionRecord }> {
    const user = await this.identityRepo.findUserByEmail(input.email);
    if (!user) {
      await this.audit.record({
        action: "auth.login_failed",
        targetType: "user",
        metadata: { reason: "invalid_credentials" },
      });
      throw new AppError("Credenciais inválidas.", 401, "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      await this.audit.record({
        actorUserId: user.id,
        action: "auth.login_failed",
        targetType: "user",
        targetId: user.id,
        metadata: { reason: "invalid_credentials" },
      });
      throw new AppError("Credenciais inválidas.", 401, "INVALID_CREDENTIALS");
    }

    const memberships = await this.membershipRepo.listActiveByUser(user.id);
    const initialStoreId = memberships[0]?.storeId ?? null;
    const session = await this.createSessionForUser(user.id, initialStoreId);

    await this.audit.record({
      actorUserId: user.id,
      storeId: initialStoreId,
      action: "auth.login_succeeded",
      targetType: "session",
      targetId: session.id,
    });

    const payload = await this.buildSessionPayload(user, session);
    return { payload, session };
  }

  async logout(session: SessionRecord): Promise<void> {
    await this.sessionRepo.deleteById(session.id);
    await this.audit.record({
      actorUserId: session.userId,
      storeId: session.activeStoreId,
      action: "auth.logout",
      targetType: "session",
      targetId: session.id,
    });
  }

  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.identityRepo.findUserByEmail(email);
    if (!user) {
      return;
    }

    const token = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(token);
    const expiresAt = new Date(Date.now() + RESET_TTL_MS).toISOString();

    await this.identityRepo.createPasswordReset({
      userId: user.id,
      tokenHash,
      expiresAt,
    });

    await this.audit.record({
      actorUserId: user.id,
      action: "auth.password_reset_requested",
      targetType: "user",
      targetId: user.id,
    });

    if (this.onPasswordReset) {
      await this.onPasswordReset({
        userId: user.id,
        email: user.email,
        token,
        expiresAt,
      });
    }
  }

  async confirmPasswordReset(input: {
    token: string;
    newPassword: string;
  }): Promise<void> {
    const tokenHash = hashOpaqueToken(input.token);
    const record =
      await this.identityRepo.findPasswordResetByTokenHash(tokenHash);
    if (!record || record.usedAt !== null) {
      throw new AppError(
        "Token de recuperação inválido ou já utilizado.",
        400,
        "RESET_TOKEN_INVALID",
      );
    }

    if (Date.parse(record.expiresAt) <= Date.now()) {
      throw new AppError(
        "Token de recuperação expirado.",
        400,
        "RESET_TOKEN_EXPIRED",
      );
    }

    const passwordHash = await hashPassword(input.newPassword);
    await this.identityRepo.updateUserPassword(record.userId, passwordHash);
    await this.identityRepo.markPasswordResetUsed(
      record.id,
      new Date().toISOString(),
    );
    await this.sessionRepo.deleteAllForUser(record.userId);

    await this.audit.record({
      actorUserId: record.userId,
      action: "auth.password_reset_confirmed",
      targetType: "user",
      targetId: record.userId,
    });
  }

  async getMe(
    user: PublicUser,
    session: SessionRecord,
  ): Promise<AuthSessionPayload> {
    const fullUser = await this.identityRepo.findUserById(user.id);
    if (!fullUser) {
      throw new AppError("Utilizador não encontrado.", 401, "UNAUTHORIZED");
    }
    return this.buildSessionPayload(fullUser, session);
  }

  async switchActiveStore(
    user: PublicUser,
    session: SessionRecord,
    storeId: string,
  ): Promise<AuthSessionPayload> {
    const membership = await this.membershipRepo.findActive(user.id, storeId);
    if (!membership) {
      await this.audit.record({
        actorUserId: user.id,
        storeId,
        action: "auth.cross_tenant_denied",
        targetType: "store",
        targetId: storeId,
        metadata: { operation: "switch_active_store" },
      });
      throw new AppError(
        "Sem autorização para aceder a esta loja.",
        403,
        "STORE_ACCESS_DENIED",
      );
    }

    const store = await this.storeRepo.findById(storeId);
    if (store?.status !== "active") {
      throw new AppError("Loja não encontrada.", 404, "STORE_NOT_FOUND");
    }

    await this.sessionRepo.updateActiveStore(session.id, storeId);
    const updatedSession: SessionRecord = {
      ...session,
      activeStoreId: storeId,
    };

    await this.audit.record({
      actorUserId: user.id,
      storeId,
      action: "auth.active_store_switched",
      targetType: "store",
      targetId: storeId,
      metadata: { role: membership.role },
    });

    const fullUser = await this.identityRepo.findUserById(user.id);
    if (!fullUser) {
      throw new AppError("Utilizador não encontrado.", 401, "UNAUTHORIZED");
    }
    return this.buildSessionPayload(fullUser, updatedSession);
  }

  async authenticateSessionId(sessionId: string): Promise<{
    user: PublicUser;
    session: SessionRecord;
  } | null> {
    const session = await this.sessionRepo.findById(sessionId);
    if (!session) {
      return null;
    }

    if (Date.parse(session.expiresAt) <= Date.now()) {
      await this.sessionRepo.deleteById(session.id);
      return null;
    }

    const user = await this.identityRepo.findUserById(session.userId);
    if (!user) {
      await this.sessionRepo.deleteById(session.id);
      return null;
    }

    return {
      user: toPublicUser(user),
      session,
    };
  }

  private async createSessionForUser(
    userId: string,
    activeStoreId: string | null,
  ): Promise<SessionRecord> {
    return this.sessionRepo.create({
      userId,
      csrfToken: generateOpaqueToken(24),
      activeStoreId,
      expiresAt: new Date(
        Date.now() + SESSION_TTL_SECONDS * 1000,
      ).toISOString(),
    });
  }

  private async buildSessionPayload(
    user: UserRecord,
    session: SessionRecord,
  ): Promise<AuthSessionPayload> {
    const memberships = await this.membershipRepo.listActiveByUser(user.id);
    const stores: StoreSummaryWithRole[] = [];

    for (const membership of memberships) {
      const store = await this.storeRepo.findById(membership.storeId);
      if (store && store.status === "active") {
        stores.push({
          id: store.id,
          name: store.name,
          currency: store.currency,
          timezone: store.timezone,
          settings: store.settings,
          role: membership.role,
          permissions: getPermissionsForRole(membership.role),
        });
      }
    }

    let activeStore =
      stores.find((store) => store.id === session.activeStoreId) ?? null;

    if (!activeStore && session.activeStoreId !== null) {
      // Membership was revoked or store archived: clear stale activeStoreId.
      await this.sessionRepo.updateActiveStore(session.id, null);
    }

    if (!activeStore && stores.length > 0 && session.activeStoreId === null) {
      activeStore = stores[0] ?? null;
    }

    return {
      user: toPublicUser(user),
      csrfToken: session.csrfToken,
      activeStoreId: activeStore?.id ?? null,
      activeStore,
      stores,
    };
  }
}
