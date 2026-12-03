import crypto from "node:crypto";
import type { AiQuotaMetric } from "../../../shared/constants.ts";
import {
  DEFAULT_DAILY_REQUEST_HARD_LIMIT,
  DEFAULT_DAILY_REQUEST_SOFT_LIMIT,
  DEFAULT_MONTHLY_TOKEN_HARD_LIMIT,
  DEFAULT_MONTHLY_TOKEN_SOFT_LIMIT,
} from "../../modules/ai/repository.ts";
import type {
  AiUsageLogRecord,
  AiUsageRepository,
  QuotaCheckResult,
  UsageQuotaRecord,
} from "../../modules/ai/types.ts";
import type { DatabaseHandle, SqlClient } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface QuotaRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  metric: AiQuotaMetric;
  period: string;
  soft_limit: string | number;
  hard_limit: string | number;
  current_usage: string | number;
  updated_at: Date | string;
}

interface UsageLogRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  provider: string;
  model: string;
  task_type: string;
  latency_ms: number;
  tokens_in: number;
  tokens_out: number;
  estimated_cost_usd: string | number;
  outcome: string;
  created_at: Date | string;
}

function mapQuota(row: QuotaRow): UsageQuotaRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    metric: row.metric,
    period: row.period,
    softLimit: Number(row.soft_limit),
    hardLimit: Number(row.hard_limit),
    currentUsage: Number(row.current_usage),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapUsageLog(row: UsageLogRow): AiUsageLogRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    provider: row.provider,
    model: row.model,
    taskType: row.task_type,
    latencyMs: Number(row.latency_ms),
    tokensIn: Number(row.tokens_in),
    tokensOut: Number(row.tokens_out),
    estimatedCostUsd: Number(row.estimated_cost_usd),
    outcome: row.outcome,
    createdAt: toIsoString(row.created_at),
  };
}

async function ensureDefaultQuotasTx(
  tx: SqlClient,
  storeId: string,
  periods: { daily: string; monthly: string },
) {
  await tx.query(
    `INSERT INTO public.usage_quotas (id, store_id, metric, period, soft_limit, hard_limit, current_usage)
     VALUES
       ($1, $2, 'ai_requests_daily', $3, $4, $5, 0),
       ($6, $2, 'ai_tokens_monthly', $7, $8, $9, 0)
     ON CONFLICT (store_id, metric, period) DO NOTHING`,
    [
      crypto.randomUUID(),
      storeId,
      periods.daily,
      DEFAULT_DAILY_REQUEST_SOFT_LIMIT,
      DEFAULT_DAILY_REQUEST_HARD_LIMIT,
      crypto.randomUUID(),
      periods.monthly,
      DEFAULT_MONTHLY_TOKEN_SOFT_LIMIT,
      DEFAULT_MONTHLY_TOKEN_HARD_LIMIT,
    ],
  );
}

export class PgAiUsageRepository implements AiUsageRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async listQuotas(
    actorUserId: string,
    storeId: string,
    periods: { daily: string; monthly: string },
  ): Promise<UsageQuotaRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      await ensureDefaultQuotasTx(tx, storeId, periods);
      const result = await tx.query<QuotaRow>(
        `SELECT id, store_id, metric, period, soft_limit, hard_limit, current_usage, updated_at
         FROM public.usage_quotas
         WHERE store_id = $1
           AND ((metric = 'ai_requests_daily' AND period = $2)
             OR (metric = 'ai_tokens_monthly' AND period = $3))
         ORDER BY metric ASC`,
        [storeId, periods.daily, periods.monthly],
      );
      return result.rows.map(mapQuota);
    });
  }

  async updateQuota(
    actorUserId: string,
    input: {
      storeId: string;
      metric: AiQuotaMetric;
      period: string;
      softLimit: number;
      hardLimit: number;
    },
  ): Promise<UsageQuotaRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<QuotaRow>(
        `INSERT INTO public.usage_quotas (id, store_id, metric, period, soft_limit, hard_limit, current_usage)
         VALUES ($1, $2, $3, $4, $5, $6, 0)
         ON CONFLICT (store_id, metric, period) DO UPDATE
           SET soft_limit = EXCLUDED.soft_limit,
               hard_limit = EXCLUDED.hard_limit,
               updated_at = now()
         RETURNING id, store_id, metric, period, soft_limit, hard_limit, current_usage, updated_at`,
        [
          crypto.randomUUID(),
          input.storeId,
          input.metric,
          input.period,
          input.softLimit,
          input.hardLimit,
        ],
      );
      return mapQuota(result.rows[0]);
    });
  }

  async listUsageLogs(
    actorUserId: string,
    storeId: string,
    limit = 50,
  ): Promise<AiUsageLogRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<UsageLogRow>(
        `SELECT id, store_id, provider, model, task_type, latency_ms, tokens_in, tokens_out, estimated_cost_usd, outcome, created_at
         FROM public.ai_usage_logs
         WHERE store_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [storeId, safeLimit],
      );
      return result.rows.map(mapUsageLog);
    });
  }

  async checkQuota(
    storeId: string,
    periods: { daily: string; monthly: string },
  ): Promise<QuotaCheckResult> {
    return this.db.transaction(async (tx) => {
      await ensureDefaultQuotasTx(tx, storeId, periods);
      const result = await tx.query<QuotaRow>(
        `SELECT id, store_id, metric, period, soft_limit, hard_limit, current_usage, updated_at
         FROM public.usage_quotas
         WHERE store_id = $1
           AND ((metric = 'ai_requests_daily' AND period = $2)
             OR (metric = 'ai_tokens_monthly' AND period = $3))
         ORDER BY metric ASC`,
        [storeId, periods.daily, periods.monthly],
      );
      const quotas = result.rows.map(mapQuota);
      const daily = quotas.find((q) => q.metric === "ai_requests_daily");
      const monthly = quotas.find((q) => q.metric === "ai_tokens_monthly");

      const exceededMetric =
        daily && daily.currentUsage >= daily.hardLimit
          ? "ai_requests_daily"
          : monthly && monthly.currentUsage >= monthly.hardLimit
            ? "ai_tokens_monthly"
            : null;

      const warningMetrics: AiQuotaMetric[] = [];
      if (daily && daily.currentUsage >= daily.softLimit) {
        warningMetrics.push("ai_requests_daily");
      }
      if (monthly && monthly.currentUsage >= monthly.softLimit) {
        warningMetrics.push("ai_tokens_monthly");
      }

      return {
        allowed: exceededMetric === null,
        exceededMetric,
        warningMetrics,
        quotas,
      };
    });
  }

  async recordUsageAndConsume(input: {
    storeId: string;
    periods: { daily: string; monthly: string };
    provider: string;
    model: string;
    taskType: string;
    latencyMs: number;
    tokensIn: number;
    tokensOut: number;
    estimatedCostUsd: number;
    outcome: string;
    consumeQuota: boolean;
  }): Promise<{
    log: AiUsageLogRecord;
    warningMetrics: AiQuotaMetric[];
    exceededMetric: AiQuotaMetric | null;
  }> {
    return this.db.transaction(async (tx) => {
      await ensureDefaultQuotasTx(tx, input.storeId, input.periods);

      const logRes = await tx.query<UsageLogRow>(
        `INSERT INTO public.ai_usage_logs (
           id, store_id, provider, model, task_type, latency_ms, tokens_in, tokens_out, estimated_cost_usd, outcome
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, store_id, provider, model, task_type, latency_ms, tokens_in, tokens_out, estimated_cost_usd, outcome, created_at`,
        [
          crypto.randomUUID(),
          input.storeId,
          input.provider,
          input.model,
          input.taskType,
          Math.max(0, Math.round(input.latencyMs)),
          Math.max(0, Math.round(input.tokensIn)),
          Math.max(0, Math.round(input.tokensOut)),
          Math.max(0, input.estimatedCostUsd),
          input.outcome,
        ],
      );

      if (input.consumeQuota) {
        await tx.query(
          `SELECT id FROM public.usage_quotas
           WHERE store_id = $1
             AND ((metric = 'ai_requests_daily' AND period = $2)
               OR (metric = 'ai_tokens_monthly' AND period = $3))
           ORDER BY metric ASC
           FOR UPDATE`,
          [input.storeId, input.periods.daily, input.periods.monthly],
        );

        await tx.query(
          `UPDATE public.usage_quotas
           SET current_usage = current_usage + 1, updated_at = now()
           WHERE store_id = $1 AND metric = 'ai_requests_daily' AND period = $2`,
          [input.storeId, input.periods.daily],
        );

        const totalTokens = Math.max(0, input.tokensIn + input.tokensOut);
        if (totalTokens > 0) {
          await tx.query(
            `UPDATE public.usage_quotas
             SET current_usage = current_usage + $3, updated_at = now()
             WHERE store_id = $1 AND metric = 'ai_tokens_monthly' AND period = $2`,
            [input.storeId, input.periods.monthly, totalTokens],
          );
        }
      }

      const quotasRes = await tx.query<QuotaRow>(
        `SELECT id, store_id, metric, period, soft_limit, hard_limit, current_usage, updated_at
         FROM public.usage_quotas
         WHERE store_id = $1
           AND ((metric = 'ai_requests_daily' AND period = $2)
             OR (metric = 'ai_tokens_monthly' AND period = $3))
         ORDER BY metric ASC`,
        [input.storeId, input.periods.daily, input.periods.monthly],
      );

      const quotas = quotasRes.rows.map(mapQuota);
      const daily = quotas.find((q) => q.metric === "ai_requests_daily");
      const monthly = quotas.find((q) => q.metric === "ai_tokens_monthly");

      const warningMetrics: AiQuotaMetric[] = [];
      if (daily && daily.currentUsage >= daily.softLimit) {
        warningMetrics.push("ai_requests_daily");
      }
      if (monthly && monthly.currentUsage >= monthly.softLimit) {
        warningMetrics.push("ai_tokens_monthly");
      }

      const exceededMetric =
        daily && daily.currentUsage >= daily.hardLimit
          ? "ai_requests_daily"
          : monthly && monthly.currentUsage >= monthly.hardLimit
            ? "ai_tokens_monthly"
            : null;

      return {
        log: mapUsageLog(logRes.rows[0]),
        warningMetrics,
        exceededMetric,
      };
    });
  }
}
