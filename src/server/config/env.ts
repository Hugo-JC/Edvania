import { z } from "zod";

const emptyToUndefined = (value: unknown) => {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
};

export const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    APP_URL: z.preprocess(
      emptyToUndefined,
      z.string().url().default("http://localhost:3000"),
    ),
    GEMINI_API_KEY: z.preprocess(
      emptyToUndefined,
      z.string().min(1).optional(),
    ),
    AI_PROVIDER_MODE: z.enum(["auto", "mock", "gemini"]).default("auto"),
    GEMINI_MODEL: z.preprocess(
      emptyToUndefined,
      z.string().min(1).default("gemini-4-hydrogen"),
    ),
    CORS_ALLOWED_ORIGINS: z
      .string()
      .optional()
      .default("")
      .transform((raw) =>
        raw
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    DB_DRIVER: z.enum(["memory", "pglite", "postgres"]).default("pglite"),
    DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    PGLITE_DATA_DIR: z.preprocess(
      emptyToUndefined,
      z.string().min(1).default(".data/pglite"),
    ),
    STORAGE_DRIVER: z.enum(["local", "supabase"]).default("local"),
    STORAGE_LOCAL_DIR: z.preprocess(
      emptyToUndefined,
      z.string().min(1).default(".data/storage"),
    ),
    STORAGE_SIGNED_URL_SECRET: z.preprocess(
      emptyToUndefined,
      z.string().min(16).optional(),
    ),
    SUPABASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
    SUPABASE_SERVICE_ROLE_KEY: z.preprocess(
      emptyToUndefined,
      z.string().min(1).optional(),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.DB_DRIVER === "postgres" && !data.DATABASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "DATABASE_URL é obrigatório quando DB_DRIVER=postgres.",
      });
    }

    if (
      data.STORAGE_DRIVER === "supabase" &&
      (!data.SUPABASE_URL || !data.SUPABASE_SERVICE_ROLE_KEY)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["SUPABASE_URL"],
        message:
          "SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios quando STORAGE_DRIVER=supabase.",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(
  rawEnv: Record<string, string | undefined>,
): ServerEnv {
  const result = serverEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${formatted}`);
  }
  return result.data;
}

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (!cachedEnv) {
    cachedEnv = parseServerEnv(process.env);
  }
  return cachedEnv;
}

export function resetServerEnvCache(): void {
  cachedEnv = null;
}
