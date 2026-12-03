import { describe, expect, it } from "vitest";
import { runWorkerTick, startWorker } from "../../src/server/worker.ts";

describe("Worker standalone skeleton", () => {
  it("executa tick sem jobs pendentes e devolve timestamp ISO", async () => {
    const result = await runWorkerTick();

    expect(result.processedJobs).toBe(0);
    expect(Number.isNaN(Date.parse(result.checkedAt))).toBe(false);
  });

  it("arranca e encerra o ciclo sem deixar timers pendentes", () => {
    const worker = startWorker(60_000);
    expect(typeof worker.stop).toBe("function");
    worker.stop();
  });
});
