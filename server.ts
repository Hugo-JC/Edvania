import "dotenv/config";
import fs from "node:fs";
import { createServer as createHttpServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApiApp } from "./src/server/app.ts";
import { getServerEnv } from "./src/server/config/env.ts";
import { createPersistentAppContainer } from "./src/server/container.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function startUnifiedServer() {
  const env = getServerEnv();
  const container = await createPersistentAppContainer(env);
  const app = createApiApp(env, undefined, container);
  const httpServer = createHttpServer(app);

  if (env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
        ws: { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
        return;
      }
      res.status(404).send("Build not found. Run npm run build first.");
    });
  }

  return httpServer.listen(env.PORT, "0.0.0.0", () => {
    console.info(
      JSON.stringify({
        level: "info",
        service: "edvania-unified",
        event: "listening",
        port: env.PORT,
        env: env.NODE_ENV,
      }),
    );
  });
}

const isEntrypoint =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("server.ts");

if (isEntrypoint) {
  void startUnifiedServer();
}
