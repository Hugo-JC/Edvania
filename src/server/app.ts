import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { ServerEnv } from "./config/env.ts";
import { getServerEnv } from "./config/env.ts";
import { type AppContainer, createAppContainer } from "./container.ts";
import { createCatalogRouter } from "./modules/catalog/routes.ts";
import {
  createAiUsageRouter,
  createConversationsRouter,
} from "./modules/conversations/routes.ts";
import { createCustomersRouter } from "./modules/customers/routes.ts";
import { createCommercialHistoryRouter } from "./modules/documents/routes.ts";
import { createAuthRouter } from "./modules/identity/routes.ts";
import { createInventoryRouter } from "./modules/inventory/routes.ts";
import { createOrdersRouter } from "./modules/orders/routes.ts";
import { createStoreDocumentsRouter } from "./modules/storage/routes.ts";
import { createStoresRouter } from "./modules/stores/routes.ts";

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode = 500,
    code = "INTERNAL_ERROR",
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function createApiApp(
  env: ServerEnv = getServerEnv(),
  configureRoutes?: (app: express.Express) => void,
  container: AppContainer = createAppContainer(),
) {
  const app = express();
  app.disable("x-powered-by");

  const standardJsonParser = express.json({ limit: "1mb" });
  const documentUploadJsonParser = express.json({ limit: "15mb" });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method === "POST" &&
      /^\/api\/stores\/[^/]+\/documents\/?$/.test(req.path)
    ) {
      documentUploadJsonParser(req, res, next);
      return;
    }
    standardJsonParser(req, res, next);
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

    const requestOrigin = req.headers.origin;
    if (
      requestOrigin &&
      env.CORS_ALLOWED_ORIGINS.length > 0 &&
      env.CORS_ALLOWED_ORIGINS.includes(requestOrigin)
    ) {
      res.setHeader("Access-Control-Allow-Origin", requestOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type,Authorization,Idempotency-Key,X-CSRF-Token",
      );
    }

    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }

    next();
  });

  app.get("/api/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "edvania-api",
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    "/api/auth",
    createAuthRouter({
      env,
      identityService: container.identityService,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/documents",
    createStoreDocumentsRouter({
      storageService: container.storageService,
      documentWorkflow: container.documentWorkflowService,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/commercial-history",
    createCommercialHistoryRouter({
      documentWorkflow: container.documentWorkflowService,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/catalog",
    createCatalogRouter({
      catalogService: container.catalogService,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/inventory",
    createInventoryRouter({
      inventoryService: container.inventoryService,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/customers",
    createCustomersRouter({
      customerService: container.customerService,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/orders",
    createOrdersRouter({
      orderService: container.orderService,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/conversations",
    createConversationsRouter({
      conversationEngine: container.conversationEngine,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores/:storeId/ai-usage",
    createAiUsageRouter({
      conversationEngine: container.conversationEngine,
      guards: container.guards,
    }),
  );

  app.use(
    "/api/stores",
    createStoresRouter({
      storeService: container.storeService,
      guards: container.guards,
    }),
  );

  if (configureRoutes) {
    configureRoutes(app);
  }

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Endpoint da API não encontrado.",
      },
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
        },
        ...(err.details ?? {}),
      });
      return;
    }

    if (
      err instanceof SyntaxError &&
      "status" in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({
        error: {
          code: "INVALID_JSON",
          message: "Corpo JSON inválido.",
        },
      });
      return;
    }

    res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Erro interno do servidor.",
      },
    });
  });

  return app;
}
