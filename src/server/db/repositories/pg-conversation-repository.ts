import crypto from "node:crypto";
import type {
  ConversationChannel,
  ConversationStatus,
  MessageDirection,
  MessageSenderType,
} from "../../../shared/constants.ts";
import {
  type PendingConversationProposal,
  pendingProposalSchema,
} from "../../../shared/conversations-ai-schemas.ts";
import type {
  ConversationRecord,
  ConversationRepository,
  CustomerMemoryRecord,
  MessageRecord,
} from "../../modules/conversations/types.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface ConversationRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  customer_id: string | null;
  merchant_user_id: string | null;
  channel: ConversationChannel;
  status: ConversationStatus;
  active_context: unknown;
  context_expires_at: Date | string | null;
  memory_summary: string;
  pending_action: unknown;
  handoff_reason: string | null;
  last_message_at: Date | string;
  retention_expires_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface MessageRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  conversation_id: string;
  direction: MessageDirection;
  sender_type: MessageSenderType;
  content: string;
  provider_message_id: string | null;
  created_at: Date | string;
}

interface CustomerMemoryRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  customer_id: string;
  preferences_json: unknown;
  frequent_variant_ids: unknown;
  notes_summary: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function parsePendingAction(raw: unknown): PendingConversationProposal | null {
  if (!raw) return null;
  const parsed = pendingProposalSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function mapConversation(row: ConversationRow): ConversationRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    customerId: row.customer_id,
    merchantUserId: row.merchant_user_id,
    channel: row.channel,
    status: row.status,
    activeContext: parseJsonObject(row.active_context),
    contextExpiresAt: row.context_expires_at
      ? toIsoString(row.context_expires_at)
      : null,
    memorySummary: row.memory_summary ?? "",
    pendingAction: parsePendingAction(row.pending_action),
    handoffReason: row.handoff_reason,
    lastMessageAt: toIsoString(row.last_message_at),
    retentionExpiresAt: row.retention_expires_at
      ? toIsoString(row.retention_expires_at)
      : null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapMessage(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    conversationId: row.conversation_id,
    direction: row.direction,
    senderType: row.sender_type,
    content: row.content,
    providerMessageId: row.provider_message_id,
    createdAt: toIsoString(row.created_at),
  };
}

function mapCustomerMemory(row: CustomerMemoryRow): CustomerMemoryRecord {
  const frequent = Array.isArray(row.frequent_variant_ids)
    ? row.frequent_variant_ids.filter((v): v is string => typeof v === "string")
    : [];

  return {
    id: row.id,
    storeId: row.store_id,
    customerId: row.customer_id,
    preferencesJson: parseJsonObject(row.preferences_json),
    frequentVariantIds: frequent,
    notesSummary: row.notes_summary ?? "",
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

const CONVERSATION_COLUMNS = `
  id, store_id, customer_id, merchant_user_id, channel, status,
  active_context, context_expires_at, memory_summary, pending_action,
  handoff_reason, last_message_at, retention_expires_at, created_at, updated_at
`;

export class PgConversationRepository implements ConversationRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async listByStore(
    actorUserId: string,
    storeId: string,
    filter?: {
      status?: ConversationStatus;
      channel?: ConversationChannel;
      customerId?: string;
    },
  ): Promise<ConversationRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const clauses: string[] = ["store_id = $1"];
      const params: unknown[] = [storeId];

      if (filter?.status) {
        params.push(filter.status);
        clauses.push(`status = $${params.length}`);
      }
      if (filter?.channel) {
        params.push(filter.channel);
        clauses.push(`channel = $${params.length}`);
      }
      if (filter?.customerId) {
        params.push(filter.customerId);
        clauses.push(`customer_id = $${params.length}`);
      }

      const result = await tx.query<ConversationRow>(
        `SELECT ${CONVERSATION_COLUMNS}
         FROM public.conversations
         WHERE ${clauses.join(" AND ")}
         ORDER BY updated_at DESC`,
        params,
      );
      return result.rows.map(mapConversation);
    });
  }

  async findById(
    actorUserId: string,
    storeId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<ConversationRow>(
        `SELECT ${CONVERSATION_COLUMNS}
         FROM public.conversations
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [storeId, conversationId],
      );
      return result.rows[0] ? mapConversation(result.rows[0]) : null;
    });
  }

  async createConversation(
    actorUserId: string,
    input: {
      storeId: string;
      customerId: string | null;
      merchantUserId: string | null;
      channel: ConversationChannel;
      contextExpiresAt: string | null;
      retentionExpiresAt: string | null;
      memorySummary?: string;
    },
  ): Promise<ConversationRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const id = crypto.randomUUID();
      const result = await tx.query<ConversationRow>(
        `INSERT INTO public.conversations (
           id, store_id, customer_id, merchant_user_id, channel, status,
           active_context, context_expires_at, memory_summary, retention_expires_at
         )
         VALUES ($1, $2, $3, $4, $5, 'open', '{}'::jsonb, $6, $7, $8)
         RETURNING ${CONVERSATION_COLUMNS}`,
        [
          id,
          input.storeId,
          input.customerId,
          input.merchantUserId,
          input.channel,
          input.contextExpiresAt,
          input.memorySummary ?? "",
          input.retentionExpiresAt,
        ],
      );
      return mapConversation(result.rows[0]);
    });
  }

  async listMessages(
    actorUserId: string,
    storeId: string,
    conversationId: string,
    limit = 100,
  ): Promise<MessageRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<MessageRow>(
        `SELECT id, store_id, conversation_id, direction, sender_type, content, provider_message_id, created_at
         FROM public.messages
         WHERE store_id = $1 AND conversation_id = $2
         ORDER BY created_at ASC
         LIMIT $3`,
        [storeId, conversationId, safeLimit],
      );
      return result.rows.map(mapMessage);
    });
  }

  async appendMessage(
    actorUserId: string,
    input: {
      storeId: string;
      conversationId: string;
      direction: MessageDirection;
      senderType: MessageSenderType;
      content: string;
      providerMessageId?: string | null;
    },
  ): Promise<MessageRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<MessageRow>(
        `INSERT INTO public.messages (
           id, store_id, conversation_id, direction, sender_type, content, provider_message_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, store_id, conversation_id, direction, sender_type, content, provider_message_id, created_at`,
        [
          crypto.randomUUID(),
          input.storeId,
          input.conversationId,
          input.direction,
          input.senderType,
          input.content,
          input.providerMessageId ?? null,
        ],
      );
      return mapMessage(result.rows[0]);
    });
  }

  async updateState(
    actorUserId: string,
    input: {
      storeId: string;
      conversationId: string;
      status?: ConversationStatus;
      activeContext?: Record<string, unknown>;
      contextExpiresAt?: string | null;
      memorySummary?: string;
      pendingAction?: PendingConversationProposal | null;
      handoffReason?: string | null;
      lastMessageAt?: string;
      retentionExpiresAt?: string | null;
    },
  ): Promise<ConversationRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const sets: string[] = ["updated_at = now()"];
      const params: unknown[] = [input.storeId, input.conversationId];

      if (input.status !== undefined) {
        params.push(input.status);
        sets.push(`status = $${params.length}`);
      }
      if (input.activeContext !== undefined) {
        params.push(JSON.stringify(input.activeContext));
        sets.push(`active_context = $${params.length}::jsonb`);
      }
      if (input.contextExpiresAt !== undefined) {
        params.push(input.contextExpiresAt);
        sets.push(`context_expires_at = $${params.length}`);
      }
      if (input.memorySummary !== undefined) {
        params.push(input.memorySummary);
        sets.push(`memory_summary = $${params.length}`);
      }
      if (input.pendingAction !== undefined) {
        params.push(
          input.pendingAction ? JSON.stringify(input.pendingAction) : null,
        );
        sets.push(`pending_action = $${params.length}::jsonb`);
      }
      if (input.handoffReason !== undefined) {
        params.push(input.handoffReason);
        sets.push(`handoff_reason = $${params.length}`);
      }
      if (input.lastMessageAt !== undefined) {
        params.push(input.lastMessageAt);
        sets.push(`last_message_at = $${params.length}`);
      }
      if (input.retentionExpiresAt !== undefined) {
        params.push(input.retentionExpiresAt);
        sets.push(`retention_expires_at = $${params.length}`);
      }

      const result = await tx.query<ConversationRow>(
        `UPDATE public.conversations
         SET ${sets.join(", ")}
         WHERE store_id = $1 AND id = $2
         RETURNING ${CONVERSATION_COLUMNS}`,
        params,
      );
      return result.rows[0] ? mapConversation(result.rows[0]) : null;
    });
  }

  async getCustomerMemory(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<CustomerMemoryRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<CustomerMemoryRow>(
        `SELECT id, store_id, customer_id, preferences_json, frequent_variant_ids, notes_summary, created_at, updated_at
         FROM public.customer_memories
         WHERE store_id = $1 AND customer_id = $2
         LIMIT 1`,
        [storeId, customerId],
      );
      return result.rows[0] ? mapCustomerMemory(result.rows[0]) : null;
    });
  }

  async upsertCustomerMemory(
    actorUserId: string,
    input: {
      storeId: string;
      customerId: string;
      preferencesJson?: Record<string, unknown>;
      frequentVariantIds?: string[];
      notesSummary?: string;
    },
  ): Promise<CustomerMemoryRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const existingRes = await tx.query<CustomerMemoryRow>(
        `SELECT id, store_id, customer_id, preferences_json, frequent_variant_ids, notes_summary, created_at, updated_at
         FROM public.customer_memories
         WHERE store_id = $1 AND customer_id = $2
         LIMIT 1`,
        [input.storeId, input.customerId],
      );
      const existing = existingRes.rows[0]
        ? mapCustomerMemory(existingRes.rows[0])
        : null;

      const nextPreferences = existing
        ? { ...existing.preferencesJson, ...(input.preferencesJson ?? {}) }
        : (input.preferencesJson ?? {});
      const nextVariants =
        input.frequentVariantIds ?? existing?.frequentVariantIds ?? [];
      const nextNotes = input.notesSummary ?? existing?.notesSummary ?? "";

      const result = await tx.query<CustomerMemoryRow>(
        `INSERT INTO public.customer_memories (
           id, store_id, customer_id, preferences_json, frequent_variant_ids, notes_summary
         )
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)
         ON CONFLICT (store_id, customer_id) DO UPDATE
           SET preferences_json = EXCLUDED.preferences_json,
               frequent_variant_ids = EXCLUDED.frequent_variant_ids,
               notes_summary = EXCLUDED.notes_summary,
               updated_at = now()
         RETURNING id, store_id, customer_id, preferences_json, frequent_variant_ids, notes_summary, created_at, updated_at`,
        [
          crypto.randomUUID(),
          input.storeId,
          input.customerId,
          JSON.stringify(nextPreferences),
          JSON.stringify(nextVariants),
          nextNotes,
        ],
      );
      return mapCustomerMemory(result.rows[0]);
    });
  }

  async expireStaleContexts(
    nowIso = new Date().toISOString(),
  ): Promise<number> {
    const result = await this.db.query<{ id: string }>(
      `UPDATE public.conversations
        SET active_context = '{}'::jsonb,
            pending_action = NULL,
            context_expires_at = NULL,
            status = CASE WHEN status = 'awaiting_confirmation' THEN 'open'::public.conversation_status ELSE status END,
            updated_at = $1::timestamptz
        WHERE context_expires_at IS NOT NULL
          AND context_expires_at <= $1::timestamptz
          AND (active_context <> '{}'::jsonb OR pending_action IS NOT NULL)
        RETURNING id`,
      [nowIso],
    );
    return result.rows.length;
  }

  async purgeExpiredRetention(
    actorUserId: string,
    storeId: string,
    nowIso = new Date().toISOString(),
  ): Promise<number> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<{ id: string }>(
        `DELETE FROM public.conversations
          WHERE store_id = $1
            AND retention_expires_at IS NOT NULL
            AND retention_expires_at <= $2::timestamptz
          RETURNING id`,
        [storeId, nowIso],
      );
      return result.rows.length;
    });
  }
}
