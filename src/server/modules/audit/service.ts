import crypto from "node:crypto";

export type AuditAction =
  | "auth.registered"
  | "auth.login_succeeded"
  | "auth.login_failed"
  | "auth.logout"
  | "auth.password_reset_requested"
  | "auth.password_reset_confirmed"
  | "auth.active_store_switched"
  | "auth.cross_tenant_denied"
  | "auth.permission_denied"
  | "store.created"
  | "store.updated"
  | "store.settings_updated"
  | "membership.invited"
  | "membership.invitation_accepted"
  | "membership.role_updated"
  | "membership.removed"
  | "catalog.category_created"
  | "catalog.category_updated"
  | "catalog.category_deleted"
  | "catalog.product_created"
  | "catalog.product_updated"
  | "catalog.variant_created"
  | "catalog.variant_updated"
  | "inventory.movement_recorded"
  | "inventory.movement_confirmation_required"
  | "customer.created"
  | "customer.updated"
  | "customer.deleted"
  | "order.created"
  | "order.approved"
  | "order.rejected"
  | "order.completed"
  | "order.cancelled"
  | "conversation.created"
  | "conversation.handoff"
  | "conversation.closed"
  | "conversation.context_expired"
  | "conversation.proposal_confirmed"
  | "conversation.proposal_rejected"
  | "conversation.retention_purged"
  | "ai.quota_warning"
  | "ai.quota_exceeded"
  | "ai.quota_updated"
  | "ai.fallback_used"
  | "ai.prompt_injection_blocked"
  | "document.uploaded"
  | "document.extracted"
  | "document.duplicate_detected"
  | "document.review_approved"
  | "document.review_rejected"
  | "document.signed_url_issued"
  | "document.downloaded"
  | "document.deleted";

export interface AuditEvent {
  id: string;
  storeId: string | null;
  actorUserId: string | null;
  action: AuditAction;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface AuditRepository {
  append(event: AuditEvent): Promise<void>;
  listByStore(storeId: string): Promise<AuditEvent[]>;
  listAll(): Promise<AuditEvent[]>;
}

export class InMemoryAuditRepository implements AuditRepository {
  private readonly events: AuditEvent[] = [];

  async append(event: AuditEvent): Promise<void> {
    this.events.push({ ...event, metadata: { ...event.metadata } });
  }

  async listByStore(storeId: string): Promise<AuditEvent[]> {
    return this.events
      .filter((event) => event.storeId === storeId)
      .map((event) => ({ ...event, metadata: { ...event.metadata } }));
  }

  async listAll(): Promise<AuditEvent[]> {
    return this.events.map((event) => ({
      ...event,
      metadata: { ...event.metadata },
    }));
  }
}

export class AuditService {
  constructor(private readonly repo: AuditRepository) {}

  async record(input: {
    storeId?: string | null;
    actorUserId?: string | null;
    action: AuditAction;
    targetType: string;
    targetId?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
  }): Promise<AuditEvent> {
    const event: AuditEvent = {
      id: crypto.randomUUID(),
      storeId: input.storeId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      metadata: input.metadata ?? {},
      createdAt: new Date().toISOString(),
    };
    await this.repo.append(event);
    return event;
  }

  async listStoreEvents(storeId: string): Promise<AuditEvent[]> {
    return this.repo.listByStore(storeId);
  }
}
