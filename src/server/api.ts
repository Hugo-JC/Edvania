import "dotenv/config";
import { createApiApp } from "./app.ts";
import { getServerEnv } from "./config/env.ts";
import { createPersistentAppContainer } from "./container.ts";

export async function startStandaloneApi() {
  const env = getServerEnv();
  const container = await createPersistentAppContainer(env);
  const app = createApiApp(env, undefined, container);

  const server = app.listen(env.PORT, "0.0.0.0", () => {
    console.info(
      JSON.stringify({
        level: "info",
        service: "edvania-api",
        event: "listening",
        port: env.PORT,
        env: env.NODE_ENV,
        dbDriver: env.DB_DRIVER,
      }),
    );
  });

  const shutdown = (signal: string) => {
    console.info(
      JSON.stringify({
        level: "info",
        service: "edvania-api",
        event: "shutdown",
        signal,
      }),
    );
    server.close(() => {
      void container.close().finally(() => {
        process.exit(0);
      });
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  return server;
}

const isEntrypoint =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("api.ts");

if (isEntrypoint) {
  void startStandaloneApi();
}
