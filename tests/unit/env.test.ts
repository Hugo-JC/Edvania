import { describe, expect, it } from "vitest";
import { parseServerEnv } from "../../src/server/config/env.ts";

describe("parseServerEnv", () => {
  it("aplica defaults seguros quando variáveis opcionais não estão definidas", () => {
    const parsed = parseServerEnv({});

    expect(parsed.NODE_ENV).toBe("development");
    expect(parsed.PORT).toBe(3000);
    expect(parsed.LOG_LEVEL).toBe("info");
    expect(parsed.APP_URL).toBe("http://localhost:3000");
    expect(parsed.GEMINI_API_KEY).toBeUndefined();
    expect(parsed.CORS_ALLOWED_ORIGINS).toEqual([]);
  });

  it("interpreta strings vazias de variáveis opcionais como undefined", () => {
    const parsed = parseServerEnv({
      NODE_ENV: "test",
      PORT: "4000",
      APP_URL: "  ",
      GEMINI_API_KEY: "",
      CORS_ALLOWED_ORIGINS:
        "https://loja.example.com, https://admin.example.com",
    });

    expect(parsed.NODE_ENV).toBe("test");
    expect(parsed.PORT).toBe(4000);
    expect(parsed.APP_URL).toBe("http://localhost:3000");
    expect(parsed.GEMINI_API_KEY).toBeUndefined();
    expect(parsed.CORS_ALLOWED_ORIGINS).toEqual([
      "https://loja.example.com",
      "https://admin.example.com",
    ]);
  });

  it("rejeita porta inválida ou APP_URL malformada", () => {
    expect(() => parseServerEnv({ PORT: "99999" })).toThrow(
      /Invalid server environment configuration/,
    );
    expect(() => parseServerEnv({ APP_URL: "not-a-url" })).toThrow(
      /Invalid server environment configuration/,
    );
  });

  it("exige DATABASE_URL para DB_DRIVER=postgres e chaves Supabase para STORAGE_DRIVER=supabase", () => {
    const defaults = parseServerEnv({});
    expect(defaults.DB_DRIVER).toBe("pglite");
    expect(defaults.PGLITE_DATA_DIR).toBe(".data/pglite");
    expect(defaults.STORAGE_DRIVER).toBe("local");
    expect(parseServerEnv({ PGLITE_DATA_DIR: "" }).PGLITE_DATA_DIR).toBe(
      ".data/pglite",
    );
    expect(
      parseServerEnv({ PGLITE_DATA_DIR: ":memory:" }).PGLITE_DATA_DIR,
    ).toBe(":memory:");

    expect(() => parseServerEnv({ DB_DRIVER: "postgres" })).toThrow(
      /DATABASE_URL/,
    );
    expect(() => parseServerEnv({ STORAGE_DRIVER: "supabase" })).toThrow(
      /SUPABASE_URL/,
    );
  });
});
