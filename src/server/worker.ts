import "dotenv/config";
import { getServerEnv } from "./config/env.ts";

import type { ConversationRepository } from "./modules/conversations/types.ts";

export interface WorkerTickResult {
  processedJobs: number;
  expiredContexts: number;
  checkedAt: string;
}

export async function runWorkerTick(options?: {
  conversationRepo?: ConversationRepository;
}): Promise<WorkerTickResult> {
  const expiredContexts = options?.conversationRepo
    ? await options.conversationRepo.expireStaleContexts()
    : 0;
  return {
    processedJobs: expiredContexts,
    expiredContexts,
    checkedAt: new Date().toISOString(),
  };
}

export function startWorker(intervalMs = 5000) {
  const env = getServerEnv();
  let stopped = false;

  console.info(
    JSON.stringify({
      level: "info",
      service: "edvania-worker",
      event: "started",
      env: env.NODE_ENV,
      intervalMs,
    }),
  );

  const timer = setInterval(() => {
    if (stopped) return;
    void runWorkerTick();
  }, intervalMs);

  const stop = (signal?: string) => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    if (signal) {
      console.info(
        JSON.stringify({
          level: "info",
          service: "edvania-worker",
          event: "stopped",
          signal,
        }),
      );
    }
  };

  process.on("SIGINT", () => {
    stop("SIGINT");
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    stop("SIGTERM");
    process.exit(0);
  });

  return { stop };
}

const isEntrypoint =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("worker.ts");

if (isEntrypoint) {
  startWorker();
}
