import crypto from "node:crypto";
import type { AiQuotaMetric } from "../../../shared/constants.ts";
import type {
  AiUsageLogRecord,
  AiUsageRepository,
  QuotaCheckResult,
  UsageQuotaRecord,
} from "./types.ts";

export const DEFAULT_DAILY_REQUEST_SOFT_LIMIT = 150;
export const DEFAULT_DAILY_REQUEST_HARD_LIMIT = 200;
export const DEFAULT_MONTHLY_TOKEN_SOFT_LIMIT = 100_000;
export const DEFAULT_MONTHLY_TOKEN_HARD_LIMIT = 150_000;

export function getCurrentQuotaPeriods(now = new Date()): {
  daily: string;
  monthly: string;
} {
  const iso = now.toISOString();
  return {
    daily: iso.slice(0, 10),
    monthly: iso.slice(0, 7),
  };
}

export class InMemoryAiUsageRepository implements AiUsageRepository {
  private readonly quotas = new Map<string, UsageQuotaRecord>();
  private readonly logs: AiUsageLogRecord[] = [];

  private quotaKey(storeId: string, metric: AiQuotaMetric, period: string) {
    return `${storeId}:${metric}:${period}`;
  }

  private ensureQuotaRecord(
    storeId: string,
    metric: AiQuotaMetric,
    period: string,
  ): UsageQuotaRecord {
    const key = this.quotaKey(storeId, metric, period);
    const existing = this.quotas.get(key);
    if (existing) {
      return existing;
    }

    const defaults =
      metric === "ai_requests_daily"
        ? {
            soft: DEFAULT_DAILY_REQUEST_SOFT_LIMIT,
            hard: DEFAULT_DAILY_REQUEST_HARD_LIMIT,
          }
        : {
            soft: DEFAULT_MONTHLY_TOKEN_SOFT_LIMIT,
            hard: DEFAULT_MONTHLY_TOKEN_HARD_LIMIT,
          };

    const record: UsageQuotaRecord = {
      id: crypto.randomUUID(),
      storeId,
      metric,
      period,
      softLimit: defaults.soft,
      hardLimit: defaults.hard,
      currentUsage: 0,
      updatedAt: new Date().toISOString(),
    };
    this.quotas.set(key, record);
    return record;
  }

  async listQuotas(
    _actorUserId: string,
    storeId: string,
    periods: { daily: string; monthly: string },
  ): Promise<UsageQuotaRecord[]> {
    const daily = this.ensureQuotaRecord(
      storeId,
      "ai_requests_daily",
      periods.daily,
    );
    const monthly = this.ensureQuotaRecord(
      storeId,
      "ai_tokens_monthly",
      periods.monthly,
    );
    return [{ ...daily }, { ...monthly }];
  }

  async updateQuota(
    _actorUserId: string,
    input: {
      storeId: string;
      metric: AiQuotaMetric;
      period: string;
      softLimit: number;
      hardLimit: number;
    },
  ): Promise<UsageQuotaRecord> {
    const record = this.ensureQuotaRecord(
      input.storeId,
      input.metric,
      input.period,
    );
    const updated: UsageQuotaRecord = {
      ...record,
      softLimit: input.softLimit,
      hardLimit: input.hardLimit,
      updatedAt: new Date().toISOString(),
    };
    this.quotas.set(
      this.quotaKey(input.storeId, input.metric, input.period),
      updated,
    );
    return { ...updated };
  }

  async listUsageLogs(
    _actorUserId: string,
    storeId: string,
    limit = 50,
  ): Promise<AiUsageLogRecord[]> {
    return this.logs
      .filter((l) => l.storeId === storeId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((l) => ({ ...l }));
  }

  async checkQuota(
    storeId: string,
    periods: { daily: string; monthly: string },
  ): Promise<QuotaCheckResult> {
    const daily = this.ensureQuotaRecord(
      storeId,
      "ai_requests_daily",
      periods.daily,
    );
    const monthly = this.ensureQuotaRecord(
      storeId,
      "ai_tokens_monthly",
      periods.monthly,
    );

    const exceededMetric =
      daily.currentUsage >= daily.hardLimit
        ? "ai_requests_daily"
        : monthly.currentUsage >= monthly.hardLimit
          ? "ai_tokens_monthly"
          : null;

    const warningMetrics: AiQuotaMetric[] = [];
    if (daily.currentUsage >= daily.softLimit) {
      warningMetrics.push("ai_requests_daily");
    }
    if (monthly.currentUsage >= monthly.softLimit) {
      warningMetrics.push("ai_tokens_monthly");
    }

    return {
      allowed: exceededMetric === null,
      exceededMetric,
      warningMetrics,
      quotas: [{ ...daily }, { ...monthly }],
    };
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
    const log: AiUsageLogRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      provider: input.provider,
      model: input.model,
      taskType: input.taskType,
      latencyMs: input.latencyMs,
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
      estimatedCostUsd: input.estimatedCostUsd,
      outcome: input.outcome,
      createdAt: new Date().toISOString(),
    };
    this.logs.push(log);

    const daily = this.ensureQuotaRecord(
      input.storeId,
      "ai_requests_daily",
      input.periods.daily,
    );
    const monthly = this.ensureQuotaRecord(
      input.storeId,
      "ai_tokens_monthly",
      input.periods.monthly,
    );

    if (input.consumeQuota) {
      const totalTokens = input.tokensIn + input.tokensOut;
      const now = new Date().toISOString();
      const nextDaily: UsageQuotaRecord = {
        ...daily,
        currentUsage: daily.currentUsage + 1,
        updatedAt: now,
      };
      const nextMonthly: UsageQuotaRecord = {
        ...monthly,
        currentUsage: monthly.currentUsage + totalTokens,
        updatedAt: now,
      };
      this.quotas.set(
        this.quotaKey(input.storeId, "ai_requests_daily", input.periods.daily),
        nextDaily,
      );
      this.quotas.set(
        this.quotaKey(
          input.storeId,
          "ai_tokens_monthly",
          input.periods.monthly,
        ),
        nextMonthly,
      );
    }

    const postCheck = await this.checkQuota(input.storeId, input.periods);
    return {
      log: { ...log },
      warningMetrics: postCheck.warningMetrics,
      exceededMetric: postCheck.exceededMetric,
    };
  }
}
