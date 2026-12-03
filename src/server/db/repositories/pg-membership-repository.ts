import crypto from "node:crypto";
import type { StoreRole } from "../../../shared/constants.ts";
import type { MembershipRepository } from "../../modules/identity/repository.ts";
import type {
  MembershipStatus,
  StoreInvitationRecord,
  StoreMembershipRecord,
} from "../../modules/identity/types.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface MembershipRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  user_id: string;
  role: StoreRole;
  status: MembershipStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface InvitationRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  email: string;
  role: StoreRole;
  token_hash: string;
  invited_by_user_id: string;
  status: "pending" | "accepted" | "revoked";
  expires_at: Date | string;
  created_at: Date | string;
}

function mapMembership(row: MembershipRow): StoreMembershipRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapInvitation(row: InvitationRow): StoreInvitationRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    email: row.email,
    role: row.role,
    tokenHash: row.token_hash,
    invitedByUserId: row.invited_by_user_id,
    status: row.status,
    expiresAt: toIsoString(row.expires_at),
    createdAt: toIsoString(row.created_at),
  };
}

export class PgMembershipRepository implements MembershipRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async findActive(
    userId: string,
    storeId: string,
  ): Promise<StoreMembershipRecord | null> {
    const result = await this.db.query<MembershipRow>(
      `SELECT id, store_id, user_id, role, status, created_at, updated_at
       FROM public.store_memberships
       WHERE user_id = $1 AND store_id = $2 AND status = 'active'
       LIMIT 1`,
      [userId, storeId],
    );
    return result.rows[0] ? mapMembership(result.rows[0]) : null;
  }

  async findAny(
    userId: string,
    storeId: string,
  ): Promise<StoreMembershipRecord | null> {
    const result = await this.db.query<MembershipRow>(
      `SELECT id, store_id, user_id, role, status, created_at, updated_at
       FROM public.store_memberships
       WHERE user_id = $1 AND store_id = $2
       LIMIT 1`,
      [userId, storeId],
    );
    return result.rows[0] ? mapMembership(result.rows[0]) : null;
  }

  async listActiveByUser(userId: string): Promise<StoreMembershipRecord[]> {
    const result = await this.db.query<MembershipRow>(
      `SELECT id, store_id, user_id, role, status, created_at, updated_at
       FROM public.store_memberships
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at ASC`,
      [userId],
    );
    return result.rows.map(mapMembership);
  }

  async listByStore(storeId: string): Promise<StoreMembershipRecord[]> {
    const result = await this.db.query<MembershipRow>(
      `SELECT id, store_id, user_id, role, status, created_at, updated_at
       FROM public.store_memberships
       WHERE store_id = $1 AND status = 'active'
       ORDER BY created_at ASC`,
      [storeId],
    );
    return result.rows.map(mapMembership);
  }

  async createOrReactivate(input: {
    storeId: string;
    userId: string;
    role: StoreRole;
  }): Promise<StoreMembershipRecord> {
    const id = crypto.randomUUID();
    const result = await this.db.query<MembershipRow>(
      `INSERT INTO public.store_memberships (id, store_id, user_id, role, status)
       VALUES ($1, $2, $3, $4::public.store_role, 'active')
       ON CONFLICT (store_id, user_id) DO UPDATE
         SET role = EXCLUDED.role,
             status = 'active',
             updated_at = now()
       RETURNING id, store_id, user_id, role, status, created_at, updated_at`,
      [id, input.storeId, input.userId, input.role],
    );
    return mapMembership(result.rows[0]);
  }

  async updateRole(
    storeId: string,
    userId: string,
    role: StoreRole,
  ): Promise<StoreMembershipRecord | null> {
    const result = await this.db.query<MembershipRow>(
      `UPDATE public.store_memberships
       SET role = $3::public.store_role, updated_at = now()
       WHERE store_id = $1 AND user_id = $2 AND status = 'active'
       RETURNING id, store_id, user_id, role, status, created_at, updated_at`,
      [storeId, userId, role],
    );
    return result.rows[0] ? mapMembership(result.rows[0]) : null;
  }

  async updateStatus(
    storeId: string,
    userId: string,
    status: MembershipStatus,
  ): Promise<StoreMembershipRecord | null> {
    const result = await this.db.query<MembershipRow>(
      `UPDATE public.store_memberships
       SET status = $3::public.membership_status, updated_at = now()
       WHERE store_id = $1 AND user_id = $2
       RETURNING id, store_id, user_id, role, status, created_at, updated_at`,
      [storeId, userId, status],
    );
    return result.rows[0] ? mapMembership(result.rows[0]) : null;
  }

  async createInvitation(input: {
    storeId: string;
    email: string;
    role: StoreRole;
    tokenHash: string;
    invitedByUserId: string;
    expiresAt: string;
  }): Promise<StoreInvitationRecord> {
    const id = crypto.randomUUID();
    const result = await this.db.query<InvitationRow>(
      `INSERT INTO public.store_invitations (
         id, store_id, email, role, token_hash, invited_by_user_id, status, expires_at
       )
       VALUES ($1, $2, $3, $4::public.store_role, $5, $6, 'pending', $7::timestamptz)
       RETURNING id, store_id, email, role, token_hash, invited_by_user_id, status, expires_at, created_at`,
      [
        id,
        input.storeId,
        input.email.trim().toLowerCase(),
        input.role,
        input.tokenHash,
        input.invitedByUserId,
        input.expiresAt,
      ],
    );
    return mapInvitation(result.rows[0]);
  }

  async findInvitationById(id: string): Promise<StoreInvitationRecord | null> {
    const result = await this.db.query<InvitationRow>(
      `SELECT id, store_id, email, role, token_hash, invited_by_user_id, status, expires_at, created_at
       FROM public.store_invitations
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return result.rows[0] ? mapInvitation(result.rows[0]) : null;
  }

  async findInvitationByTokenHash(
    tokenHash: string,
  ): Promise<StoreInvitationRecord | null> {
    const result = await this.db.query<InvitationRow>(
      `SELECT id, store_id, email, role, token_hash, invited_by_user_id, status, expires_at, created_at
       FROM public.store_invitations
       WHERE token_hash = $1
       LIMIT 1`,
      [tokenHash],
    );
    return result.rows[0] ? mapInvitation(result.rows[0]) : null;
  }

  async listPendingInvitationsByEmail(
    email: string,
  ): Promise<StoreInvitationRecord[]> {
    const result = await this.db.query<InvitationRow>(
      `SELECT id, store_id, email, role, token_hash, invited_by_user_id, status, expires_at, created_at
       FROM public.store_invitations
       WHERE lower(email) = $1 AND status = 'pending' AND expires_at > now()
       ORDER BY created_at DESC`,
      [email.trim().toLowerCase()],
    );
    return result.rows.map(mapInvitation);
  }

  async listInvitationsByStore(
    storeId: string,
  ): Promise<StoreInvitationRecord[]> {
    const result = await this.db.query<InvitationRow>(
      `SELECT id, store_id, email, role, token_hash, invited_by_user_id, status, expires_at, created_at
       FROM public.store_invitations
       WHERE store_id = $1 AND status = 'pending'
       ORDER BY created_at DESC`,
      [storeId],
    );
    return result.rows.map(mapInvitation);
  }

  async markInvitationAccepted(id: string): Promise<void> {
    await this.db.query(
      `UPDATE public.store_invitations
       SET status = 'accepted'
       WHERE id = $1`,
      [id],
    );
  }
}
