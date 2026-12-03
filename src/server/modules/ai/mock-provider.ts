import { buildDeterministicFallbackDecision } from "./deterministic-fallback.ts";
import type {
  AIProvider,
  AiGatewayRequest,
  AiProviderResponse,
} from "./types.ts";

export class MockAIProvider implements AIProvider {
  readonly providerName = "mock";
  readonly modelName = "edvania-mock-v1";

  async generateDecision(req: AiGatewayRequest): Promise<AiProviderResponse> {
    const decision = buildDeterministicFallbackDecision(req);
    const approxTokensIn = Math.max(
      24,
      Math.ceil((req.normalizedMessage.length + req.catalog.length * 40) / 4),
    );
    const approxTokensOut = Math.max(18, Math.ceil(decision.reply.length / 4));

    return {
      decision,
      tokensIn: approxTokensIn,
      tokensOut: approxTokensOut,
      estimatedCostUsd: 0,
    };
  }
}
