import type {
  AuditAction,
  AuditEvent,
  AuditRepository,
} from "../../modules/audit/service.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface AuditRow extends Record<string, unknown> {
  id: string;
  store_id: string | null;
  actor_user_id: string | null;
  action: AuditAction;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, string | number | boolean | null> | string;
  created_at: Date | string;
}

function mapAudit(row: AuditRow): AuditEvent {
  const parsedMetadata =
    typeof row.metadata === "string"
      ? (JSON.parse(row.metadata) as Record<
          string,
          string | number | boolean | null
        >)
      : row.metadata;

  return {
    id: row.id,
    storeId: row.store_id,
    actorUserId: row.actor_user_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    metadata: parsedMetadata ?? {},
    createdAt: toIsoString(row.created_at),
  };
}

export class PgAuditRepository implements AuditRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async append(event: AuditEvent): Promise<void> {
    await this.db.query(
      `INSERT INTO public.audit_logs (
         id, store_id, actor_user_id, action, target_type, target_id, metadata, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)`,
      [
        event.id,
        event.storeId,
        event.actorUserId,
        event.action,
        event.targetType,
        event.targetId,
        JSON.stringify(event.metadata),
        event.createdAt,
      ],
    );
  }

  async listByStore(storeId: string): Promise<AuditEvent[]> {
    const result = await this.db.query<AuditRow>(
      `SELECT id, store_id, actor_user_id, action, target_type, target_id, metadata, created_at
       FROM public.audit_logs
       WHERE store_id = $1
       ORDER BY created_at ASC`,
      [storeId],
    );
    return result.rows.map(mapAudit);
  }

  async listAll(): Promise<AuditEvent[]> {
    const result = await this.db.query<AuditRow>(
      `SELECT id, store_id, actor_user_id, action, target_type, target_id, metadata, created_at
       FROM public.audit_logs
       ORDER BY created_at ASC`,
    );
    return result.rows.map(mapAudit);
  }
}
