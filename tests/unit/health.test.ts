import request from "supertest";
import { describe, expect, it } from "vitest";
import { AppError, createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";

describe("API HTTP base", () => {
  const env = parseServerEnv({
    NODE_ENV: "test",
    PORT: "3000",
    CORS_ALLOWED_ORIGINS: "https://app.edvania.test",
  });

  it("GET /api/health responde 200 OK com cabeçalhos de segurança e sem segredos", async () => {
    const app = createApiApp(env);
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("edvania-api");
    expect(res.body.environment).toBe("test");
    expect(typeof res.body.timestamp).toBe("string");
    expect(res.body.GEMINI_API_KEY).toBeUndefined();
  });

  it("devolve 404 estruturado em rotas /api desconhecidas", async () => {
    const app = createApiApp(env);
    const res = await request(app).get("/api/inexistente");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Endpoint da API não encontrado.",
      },
    });
  });

  it("aplica CORS apenas para origens explicitamente configuradas", async () => {
    const app = createApiApp(env);

    const allowed = await request(app)
      .get("/api/health")
      .set("Origin", "https://app.edvania.test");
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "https://app.edvania.test",
    );

    const blocked = await request(app)
      .get("/api/health")
      .set("Origin", "https://malicious.example.com");
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("sanitiza erros inesperados sem expor stack trace", async () => {
    const app = createApiApp(env, (router) => {
      router.get("/api/boom-test", () => {
        throw new AppError("Falha controlada", 422, "VALIDATION_FAILED");
      });
      router.get("/api/unexpected-test", () => {
        throw new Error("Detalhes internos sensíveis");
      });
    });

    const controlled = await request(app).get("/api/boom-test");
    expect(controlled.status).toBe(422);
    expect(controlled.body).toEqual({
      error: {
        code: "VALIDATION_FAILED",
        message: "Falha controlada",
      },
    });

    const unexpected = await request(app).get("/api/unexpected-test");
    expect(unexpected.status).toBe(500);
    expect(unexpected.body).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "Erro interno do servidor.",
      },
    });
    expect(JSON.stringify(unexpected.body)).not.toContain(
      "Detalhes internos sensíveis",
    );
  });

  it("devolve 400 estruturado em JSON malformado", async () => {
    const app = createApiApp(env, (router) => {
      router.post("/api/echo-test", (_req, res) => {
        res.status(200).json({ ok: true });
      });
    });

    const res = await request(app)
      .post("/api/echo-test")
      .set("Content-Type", "application/json")
      .send("{invalid-json");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: {
        code: "INVALID_JSON",
        message: "Corpo JSON inválido.",
      },
    });
  });
});
