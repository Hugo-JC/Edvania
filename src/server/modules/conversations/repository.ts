import crypto from "node:crypto";
import type {
  ConversationChannel,
  ConversationStatus,
  MessageDirection,
  MessageSenderType,
} from "../../../shared/constants.ts";
import type { PendingConversationProposal } from "../../../shared/conversations-ai-schemas.ts";
import type {
  ConversationRecord,
  ConversationRepository,
  CustomerMemoryRecord,
  MessageRecord,
} from "./types.ts";

export class InMemoryConversationRepository implements ConversationRepository {
  private readonly conversations = new Map<string, ConversationRecord>();
  private readonly messages = new Map<string, MessageRecord[]>();
  private readonly customerMemories = new Map<string, CustomerMemoryRecord>();

  private memoryKey(storeId: string, customerId: string) {
    return `${storeId}:${customerId}`;
  }

  async listByStore(
    _actorUserId: string,
    storeId: string,
    filter?: {
      status?: ConversationStatus;
      channel?: ConversationChannel;
      customerId?: string;
    },
  ): Promise<ConversationRecord[]> {
    return Array.from(this.conversations.values())
      .filter((c) => {
        if (c.storeId !== storeId) return false;
        if (filter?.status && c.status !== filter.status) return false;
        if (filter?.channel && c.channel !== filter.channel) return false;
        if (filter?.customerId && c.customerId !== filter.customerId)
          return false;
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({
        ...c,
        activeContext: { ...c.activeContext },
      }));
  }

  async findById(
    _actorUserId: string,
    storeId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    const found = this.conversations.get(conversationId);
    if (!found || found.storeId !== storeId) {
      return null;
    }
    return {
      ...found,
      activeContext: { ...found.activeContext },
    };
  }

  async createConversation(
    _actorUserId: string,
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
    const now = new Date().toISOString();
    const record: ConversationRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      customerId: input.customerId,
      merchantUserId: input.merchantUserId,
      channel: input.channel,
      status: "open",
      activeContext: {},
      contextExpiresAt: input.contextExpiresAt,
      memorySummary: input.memorySummary ?? "",
      pendingAction: null,
      handoffReason: null,
      lastMessageAt: now,
      retentionExpiresAt: input.retentionExpiresAt,
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.set(record.id, record);
    this.messages.set(record.id, []);
    return { ...record };
  }

  async listMessages(
    _actorUserId: string,
    storeId: string,
    conversationId: string,
    limit = 100,
  ): Promise<MessageRecord[]> {
    const conv = this.conversations.get(conversationId);
    if (!conv || conv.storeId !== storeId) {
      return [];
    }
    const list = this.messages.get(conversationId) ?? [];
    return list.slice(-limit).map((m) => ({ ...m }));
  }

  async appendMessage(
    _actorUserId: string,
    input: {
      storeId: string;
      conversationId: string;
      direction: MessageDirection;
      senderType: MessageSenderType;
      content: string;
      providerMessageId?: string | null;
    },
  ): Promise<MessageRecord> {
    const msg: MessageRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      conversationId: input.conversationId,
      direction: input.direction,
      senderType: input.senderType,
      content: input.content,
      providerMessageId: input.providerMessageId ?? null,
      createdAt: new Date().toISOString(),
    };
    const list = this.messages.get(input.conversationId) ?? [];
    list.push(msg);
    this.messages.set(input.conversationId, list);
    return { ...msg };
  }

  async updateState(
    _actorUserId: string,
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
    const existing = this.conversations.get(input.conversationId);
    if (!existing || existing.storeId !== input.storeId) {
      return null;
    }

    const updated: ConversationRecord = {
      ...existing,
      status: input.status ?? existing.status,
      activeContext:
        input.activeContext !== undefined
          ? { ...input.activeContext }
          : existing.activeContext,
      contextExpiresAt:
        input.contextExpiresAt !== undefined
          ? input.contextExpiresAt
          : existing.contextExpiresAt,
      memorySummary:
        input.memorySummary !== undefined
          ? input.memorySummary
          : existing.memorySummary,
      pendingAction:
        input.pendingAction !== undefined
          ? input.pendingAction
          : existing.pendingAction,
      handoffReason:
        input.handoffReason !== undefined
          ? input.handoffReason
          : existing.handoffReason,
      lastMessageAt: input.lastMessageAt ?? existing.lastMessageAt,
      retentionExpiresAt:
        input.retentionExpiresAt !== undefined
          ? input.retentionExpiresAt
          : existing.retentionExpiresAt,
      updatedAt: new Date().toISOString(),
    };
    this.conversations.set(updated.id, updated);
    return { ...updated, activeContext: { ...updated.activeContext } };
  }

  async getCustomerMemory(
    _actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<CustomerMemoryRecord | null> {
    const found = this.customerMemories.get(
      this.memoryKey(storeId, customerId),
    );
    return found
      ? {
          ...found,
          preferencesJson: { ...found.preferencesJson },
          frequentVariantIds: [...found.frequentVariantIds],
        }
      : null;
  }

  async upsertCustomerMemory(
    _actorUserId: string,
    input: {
      storeId: string;
      customerId: string;
      preferencesJson?: Record<string, unknown>;
      frequentVariantIds?: string[];
      notesSummary?: string;
    },
  ): Promise<CustomerMemoryRecord> {
    const key = this.memoryKey(input.storeId, input.customerId);
    const existing = this.customerMemories.get(key);
    const now = new Date().toISOString();

    const record: CustomerMemoryRecord = existing
      ? {
          ...existing,
          preferencesJson:
            input.preferencesJson !== undefined
              ? { ...existing.preferencesJson, ...input.preferencesJson }
              : existing.preferencesJson,
          frequentVariantIds:
            input.frequentVariantIds !== undefined
              ? [...input.frequentVariantIds]
              : existing.frequentVariantIds,
          notesSummary:
            input.notesSummary !== undefined
              ? input.notesSummary
              : existing.notesSummary,
          updatedAt: now,
        }
      : {
          id: crypto.randomUUID(),
          storeId: input.storeId,
          customerId: input.customerId,
          preferencesJson: input.preferencesJson ?? {},
          frequentVariantIds: input.frequentVariantIds ?? [],
          notesSummary: input.notesSummary ?? "",
          createdAt: now,
          updatedAt: now,
        };

    this.customerMemories.set(key, record);
    return {
      ...record,
      preferencesJson: { ...record.preferencesJson },
      frequentVariantIds: [...record.frequentVariantIds],
    };
  }

  async expireStaleContexts(
    nowIso = new Date().toISOString(),
  ): Promise<number> {
    let count = 0;
    const nowMs = new Date(nowIso).getTime();
    for (const [id, conv] of this.conversations.entries()) {
      if (
        conv.contextExpiresAt &&
        new Date(conv.contextExpiresAt).getTime() <= nowMs &&
        (Object.keys(conv.activeContext).length > 0 ||
          conv.pendingAction !== null)
      ) {
        this.conversations.set(id, {
          ...conv,
          activeContext: {},
          pendingAction: null,
          contextExpiresAt: null,
          status:
            conv.status === "awaiting_confirmation" ? "open" : conv.status,
          updatedAt: nowIso,
        });
        count += 1;
      }
    }
    return count;
  }

  async purgeExpiredRetention(
    _actorUserId: string,
    storeId: string,
    nowIso = new Date().toISOString(),
  ): Promise<number> {
    let count = 0;
    const nowMs = new Date(nowIso).getTime();
    for (const [id, conv] of this.conversations.entries()) {
      if (
        conv.storeId === storeId &&
        conv.retentionExpiresAt &&
        new Date(conv.retentionExpiresAt).getTime() <= nowMs
      ) {
        this.conversations.delete(id);
        this.messages.delete(id);
        count += 1;
      }
    }
    return count;
  }
}
