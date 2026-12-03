import type { StoreSettings } from "../../../shared/catalog-inventory-schemas.ts";
import type { StoreRole } from "../../../shared/constants.ts";
import { getPermissionsForRole } from "../../../shared/permissions.ts";
import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import { generateOpaqueToken, hashOpaqueToken } from "../identity/password.ts";
import type {
  IdentityRepository,
  MembershipRepository,
  SessionRepository,
} from "../identity/repository.ts";
import type {
  PublicUser,
  SessionRecord,
  StoreInvitationRecord,
  StoreRecord,
} from "../identity/types.ts";
import type { StoreRepository } from "./repository.ts";

const INVITATION_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours

export interface InvitationNotification {
  invitationId: string;
  storeId: string;
  storeName: string;
  email: string;
  role: StoreRole;
  token: string;
  expiresAt: string;
}

export interface StoreMemberView {
  userId: string;
  email: string;
  displayName: string;
  role: StoreRole;
  joinedAt: string;
}

export interface StoreInvitationView {
  id: string;
  storeId: string;
  storeName: string;
  email: string;
  role: StoreRole;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export class StoreService {
  constructor(
    private readonly storeRepo: StoreRepository,
    private readonly membershipRepo: MembershipRepository,
    private readonly identityRepo: IdentityRepository,
    private readonly sessionRepo: SessionRepository,
    private readonly audit: AuditService,
    private readonly onInvitationCreated?: (
      notification: InvitationNotification,
    ) => Promise<void> | void,
  ) {}

  async listUserStores(userId: string) {
    const memberships = await this.membershipRepo.listActiveByUser(userId);
    const results = [];

    for (const membership of memberships) {
      const store = await this.storeRepo.findById(membership.storeId);
      if (store && store.status === "active") {
        results.push({
          ...store,
          role: membership.role,
          permissions: getPermissionsForRole(membership.role),
        });
      }
    }

    return results;
  }

  async createStore(
    user: PublicUser,
    session: SessionRecord,
    input: { name: string; timezone: string },
  ) {
    const store = await this.storeRepo.create(input);
    const membership = await this.membershipRepo.createOrReactivate({
      storeId: store.id,
      userId: user.id,
      role: "owner",
    });

    if (session.activeStoreId === null) {
      await this.sessionRepo.updateActiveStore(session.id, store.id);
    }

    await this.audit.record({
      actorUserId: user.id,
      storeId: store.id,
      action: "store.created",
      targetType: "store",
      targetId: store.id,
    });

    return {
      ...store,
      role: membership.role,
      permissions: getPermissionsForRole(membership.role),
    };
  }

  async updateStore(
    storeId: string,
    actorUserId: string,
    patch: {
      name?: string;
      timezone?: string;
      settings?: Partial<StoreSettings>;
    },
  ): Promise<StoreRecord> {
    const updated = await this.storeRepo.update(storeId, patch);
    if (!updated) {
      throw new AppError("Loja não encontrada.", 404, "STORE_NOT_FOUND");
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: patch.settings ? "store.settings_updated" : "store.updated",
      targetType: "store",
      targetId: storeId,
      metadata: {
        updatedName: patch.name !== undefined,
        updatedTimezone: patch.timezone !== undefined,
        updatedSettings: patch.settings !== undefined,
      },
    });

    return updated;
  }

  async listMembers(storeId: string): Promise<{
    members: StoreMemberView[];
    pendingInvitations: StoreInvitationView[];
  }> {
    const store = await this.storeRepo.findById(storeId);
    if (!store) {
      throw new AppError("Loja não encontrada.", 404, "STORE_NOT_FOUND");
    }

    const memberships = await this.membershipRepo.listByStore(storeId);
    const members: StoreMemberView[] = [];

    for (const membership of memberships) {
      const user = await this.identityRepo.findUserById(membership.userId);
      if (user) {
        members.push({
          userId: user.id,
          email: user.email,
          displayName: user.displayName,
          role: membership.role,
          joinedAt: membership.createdAt,
        });
      }
    }

    const invitations =
      await this.membershipRepo.listInvitationsByStore(storeId);
    const now = Date.now();
    const pendingInvitations: StoreInvitationView[] = invitations
      .filter((inv) => Date.parse(inv.expiresAt) > now)
      .map((inv) => ({
        id: inv.id,
        storeId: inv.storeId,
        storeName: store.name,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        expiresAt: inv.expiresAt,
        createdAt: inv.createdAt,
      }));

    return { members, pendingInvitations };
  }

  async inviteMember(
    store: StoreRecord,
    actorUserId: string,
    input: { email: string; role: StoreRole },
  ): Promise<StoreInvitationView> {
    const existingUser = await this.identityRepo.findUserByEmail(input.email);
    if (existingUser) {
      const existingMembership = await this.membershipRepo.findActive(
        existingUser.id,
        store.id,
      );
      if (existingMembership) {
        throw new AppError(
          "Este utilizador já é membro ativo da loja.",
          409,
          "ALREADY_MEMBER",
        );
      }
    }

    const token = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(token);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS).toISOString();

    const invitation = await this.membershipRepo.createInvitation({
      storeId: store.id,
      email: input.email,
      role: input.role,
      tokenHash,
      invitedByUserId: actorUserId,
      expiresAt,
    });

    await this.audit.record({
      actorUserId,
      storeId: store.id,
      action: "membership.invited",
      targetType: "invitation",
      targetId: invitation.id,
      metadata: { role: input.role },
    });

    if (this.onInvitationCreated) {
      await this.onInvitationCreated({
        invitationId: invitation.id,
        storeId: store.id,
        storeName: store.name,
        email: invitation.email,
        role: invitation.role,
        token,
        expiresAt: invitation.expiresAt,
      });
    }

    return {
      id: invitation.id,
      storeId: invitation.storeId,
      storeName: store.name,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
    };
  }

  async listPendingInvitationsForUser(
    user: PublicUser,
  ): Promise<StoreInvitationView[]> {
    const invitations = await this.membershipRepo.listPendingInvitationsByEmail(
      user.email,
    );
    const result: StoreInvitationView[] = [];

    for (const inv of invitations) {
      const store = await this.storeRepo.findById(inv.storeId);
      if (store && store.status === "active") {
        result.push({
          id: inv.id,
          storeId: inv.storeId,
          storeName: store.name,
          email: inv.email,
          role: inv.role,
          status: inv.status,
          expiresAt: inv.expiresAt,
          createdAt: inv.createdAt,
        });
      }
    }

    return result;
  }

  async acceptInvitationByToken(token: string, user: PublicUser) {
    const tokenHash = hashOpaqueToken(token);
    const invitation =
      await this.membershipRepo.findInvitationByTokenHash(tokenHash);
    if (!invitation) {
      throw new AppError(
        "Convite inválido ou não encontrado.",
        404,
        "INVITATION_NOT_FOUND",
      );
    }
    return this.finalizeInvitationAcceptance(invitation, user);
  }

  async acceptInvitationById(invitationId: string, user: PublicUser) {
    const invitation =
      await this.membershipRepo.findInvitationById(invitationId);
    if (!invitation) {
      throw new AppError(
        "Convite inválido ou não encontrado.",
        404,
        "INVITATION_NOT_FOUND",
      );
    }
    return this.finalizeInvitationAcceptance(invitation, user);
  }

  async updateMemberRole(
    storeId: string,
    actorUserId: string,
    targetUserId: string,
    newRole: StoreRole,
  ) {
    const targetMembership = await this.membershipRepo.findActive(
      targetUserId,
      storeId,
    );
    if (!targetMembership) {
      throw new AppError("Membro não encontrado.", 404, "MEMBER_NOT_FOUND");
    }

    if (targetMembership.role === "owner" && newRole !== "owner") {
      await this.ensureAnotherActiveOwnerExists(storeId, targetUserId);
    }

    const updated = await this.membershipRepo.updateRole(
      storeId,
      targetUserId,
      newRole,
    );
    if (!updated) {
      throw new AppError("Membro não encontrado.", 404, "MEMBER_NOT_FOUND");
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: "membership.role_updated",
      targetType: "membership",
      targetId: updated.id,
      metadata: {
        targetUserId,
        previousRole: targetMembership.role,
        newRole,
      },
    });

    return updated;
  }

  async removeMember(
    storeId: string,
    actorUserId: string,
    targetUserId: string,
  ): Promise<void> {
    const targetMembership = await this.membershipRepo.findActive(
      targetUserId,
      storeId,
    );
    if (!targetMembership) {
      throw new AppError("Membro não encontrado.", 404, "MEMBER_NOT_FOUND");
    }

    if (targetMembership.role === "owner") {
      await this.ensureAnotherActiveOwnerExists(storeId, targetUserId);
    }

    await this.membershipRepo.updateStatus(storeId, targetUserId, "revoked");
    await this.sessionRepo.clearActiveStoreForUser(targetUserId, storeId);

    await this.audit.record({
      actorUserId,
      storeId,
      action: "membership.removed",
      targetType: "membership",
      targetId: targetMembership.id,
      metadata: { targetUserId },
    });
  }

  private async ensureAnotherActiveOwnerExists(
    storeId: string,
    excludedUserId: string,
  ): Promise<void> {
    const memberships = await this.membershipRepo.listByStore(storeId);
    const otherOwners = memberships.filter(
      (m) => m.role === "owner" && m.userId !== excludedUserId,
    );
    if (otherOwners.length === 0) {
      throw new AppError(
        "A loja tem de manter pelo menos um Owner ativo.",
        409,
        "LAST_OWNER_REQUIRED",
      );
    }
  }

  private async finalizeInvitationAcceptance(
    invitation: StoreInvitationRecord,
    user: PublicUser,
  ) {
    if (invitation.status !== "pending") {
      throw new AppError(
        "Este convite já foi utilizado ou revogado.",
        409,
        "INVITATION_NOT_PENDING",
      );
    }

    if (Date.parse(invitation.expiresAt) <= Date.now()) {
      throw new AppError("Convite expirado.", 410, "INVITATION_EXPIRED");
    }

    if (invitation.email !== user.email.toLowerCase()) {
      throw new AppError(
        "Este convite pertence a outro endereço de email.",
        403,
        "INVITATION_EMAIL_MISMATCH",
      );
    }

    const store = await this.storeRepo.findById(invitation.storeId);
    if (store?.status !== "active") {
      throw new AppError("Loja não encontrada.", 404, "STORE_NOT_FOUND");
    }

    const membership = await this.membershipRepo.createOrReactivate({
      storeId: invitation.storeId,
      userId: user.id,
      role: invitation.role,
    });
    await this.membershipRepo.markInvitationAccepted(invitation.id);

    await this.audit.record({
      actorUserId: user.id,
      storeId: invitation.storeId,
      action: "membership.invitation_accepted",
      targetType: "membership",
      targetId: membership.id,
      metadata: { role: membership.role },
    });

    return {
      storeId: store.id,
      storeName: store.name,
      role: membership.role,
      permissions: getPermissionsForRole(membership.role),
    };
  }
}
