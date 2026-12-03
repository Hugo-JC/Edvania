import type {
  ConversationChannel,
  ConversationStatus,
  MessageDirection,
  MessageSenderType,
} from "../../../shared/constants.ts";
import type { PendingConversationProposal } from "../../../shared/conversations-ai-schemas.ts";

export interface ConversationRecord {
  id: string;
  storeId: string;
  customerId: string | null;
  merchantUserId: string | null;
  channel: ConversationChannel;
  status: ConversationStatus;
  activeContext: Record<string, unknown>;
  contextExpiresAt: string | null;
  memorySummary: string;
  pendingAction: PendingConversationProposal | null;
  handoffReason: string | null;
  lastMessageAt: string;
  retentionExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRecord {
  id: string;
  storeId: string;
  conversationId: string;
  direction: MessageDirection;
  senderType: MessageSenderType;
  content: string;
  providerMessageId: string | null;
  createdAt: string;
}

export interface CustomerMemoryRecord {
  id: string;
  storeId: string;
  customerId: string;
  preferencesJson: Record<string, unknown>;
  frequentVariantIds: string[];
  notesSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationView extends ConversationRecord {
  customerName: string | null;
  customerPhone: string | null;
  contextExpired: boolean;
}

export interface ConversationDetailView extends ConversationView {
  messages: MessageRecord[];
  customerMemory: CustomerMemoryRecord | null;
}

export interface ConversationRepository {
  listByStore(
    actorUserId: string,
    storeId: string,
    filter?: {
      status?: ConversationStatus;
      channel?: ConversationChannel;
      customerId?: string;
    },
  ): Promise<ConversationRecord[]>;
  findById(
    actorUserId: string,
    storeId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null>;
  createConversation(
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
  ): Promise<ConversationRecord>;
  listMessages(
    actorUserId: string,
    storeId: string,
    conversationId: string,
    limit?: number,
  ): Promise<MessageRecord[]>;
  appendMessage(
    actorUserId: string,
    input: {
      storeId: string;
      conversationId: string;
      direction: MessageDirection;
      senderType: MessageSenderType;
      content: string;
      providerMessageId?: string | null;
    },
  ): Promise<MessageRecord>;
  updateState(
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
  ): Promise<ConversationRecord | null>;
  getCustomerMemory(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<CustomerMemoryRecord | null>;
  upsertCustomerMemory(
    actorUserId: string,
    input: {
      storeId: string;
      customerId: string;
      preferencesJson?: Record<string, unknown>;
      frequentVariantIds?: string[];
      notesSummary?: string;
    },
  ): Promise<CustomerMemoryRecord>;
  expireStaleContexts(nowIso?: string): Promise<number>;
  purgeExpiredRetention(
    actorUserId: string,
    storeId: string,
    nowIso?: string,
  ): Promise<number>;
}
