import type { NextFunction, Request, Response } from "express";

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, BucketEntry>();

  const getKey =
    options.keyGenerator ??
    ((req: Request) => req.ip || req.socket.remoteAddress || "unknown");

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = getKey(req);

    // Opportunistic cleanup to keep memory bounded without open timers.
    if (buckets.size > 1000) {
      for (const [entryKey, entry] of buckets.entries()) {
        if (entry.resetAt <= now) {
          buckets.delete(entryKey);
        }
      }
    }

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, {
        count: 1,
        resetAt: now + options.windowMs,
      });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000),
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message:
            "Demasiadas tentativas. Tente novamente dentro de instantes.",
        },
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
