import type { ServerEnv } from "./config/env.ts";
import { getServerEnv } from "./config/env.ts";
import {
  createPGliteDatabase,
  createPostgresDatabase,
  type DatabaseHandle,
} from "./db/client.ts";
import { runMigrations } from "./db/migrator.ts";
import { PgAiUsageRepository } from "./db/repositories/pg-ai-usage-repository.ts";
import { PgAuditRepository } from "./db/repositories/pg-audit-repository.ts";
import { PgCatalogRepository } from "./db/repositories/pg-catalog-repository.ts";
import { PgConversationRepository } from "./db/repositories/pg-conversation-repository.ts";
import { PgCustomerRepository } from "./db/repositories/pg-customer-repository.ts";
import {
  PgDocumentRepository,
  PgDocumentExtractionRepository,
} from "./db/repositories/pg-document-repository.ts";
import {
  PgIdentityRepository,
  PgSessionRepository,
} from "./db/repositories/pg-identity-repository.ts";
import { PgInventoryRepository } from "./db/repositories/pg-inventory-repository.ts";
import { PgMembershipRepository } from "./db/repositories/pg-membership-repository.ts";
import { PgOrderRepository } from "./db/repositories/pg-order-repository.ts";
import { PgStoreRepository } from "./db/repositories/pg-store-repository.ts";
import { AIProviderGateway } from "./modules/ai/gateway.ts";
import { InMemoryAiUsageRepository } from "./modules/ai/repository.ts";
import type { AIProvider, AiUsageRepository } from "./modules/ai/types.ts";
import {
  type AuditRepository,
  AuditService,
  InMemoryAuditRepository,
} from "./modules/audit/service.ts";
import { InMemoryCatalogRepository } from "./modules/catalog/repository.ts";
import { CatalogService } from "./modules/catalog/service.ts";
import type { CatalogRepository } from "./modules/catalog/types.ts";
import { InMemoryConversationRepository } from "./modules/conversations/repository.ts";
import { ConversationEngine } from "./modules/conversations/service.ts";
import type { ConversationRepository } from "./modules/conversations/types.ts";
import { InMemoryCustomerRepository } from "./modules/customers/repository.ts";
import { CustomerService } from "./modules/customers/service.ts";
import type { CustomerRepository } from "./modules/customers/types.ts";
import { MockOCRProvider } from "./modules/documents/mock-ocr-provider.ts";
import { InMemoryDocumentExtractionRepository } from "./modules/documents/repository.ts";
import { DocumentWorkflowService } from "./modules/documents/service.ts";
import type {
  DocumentExtractionRepository,
  OCRProvider,
} from "./modules/documents/types.ts";
import { createAuthGuards } from "./modules/identity/middleware.ts";
import {
  type IdentityRepository,
  InMemoryIdentityRepository,
  InMemoryMembershipRepository,
  InMemorySessionRepository,
  type MembershipRepository,
  type SessionRepository,
} from "./modules/identity/repository.ts";
import {
  IdentityService,
  type PasswordResetNotification,
} from "./modules/identity/service.ts";
import { InMemoryInventoryRepository } from "./modules/inventory/repository.ts";
import { InventoryService } from "./modules/inventory/service.ts";
import type { InventoryRepository } from "./modules/inventory/types.ts";
import { InMemoryOrderRepository } from "./modules/orders/repository.ts";
import { OrderService } from "./modules/orders/service.ts";
import type { OrderRepository } from "./modules/orders/types.ts";
import {
  InMemoryDocumentRepository,
  LocalPrivateObjectStorage,
  PrivateStorageService,
  SupabasePrivateObjectStorage,
} from "./modules/storage/service.ts";
import type {
  DocumentMetadataRepository,
  ObjectStorageBackend,
} from "./modules/storage/types.ts";
import {
  InMemoryStoreRepository,
  type StoreRepository,
} from "./modules/stores/repository.ts";
import {
  type InvitationNotification,
  StoreService,
} from "./modules/stores/service.ts";

export type { InvitationNotification, PasswordResetNotification };

export interface AppContainerOptions {
  storageLocalDir?: string;
  storageSignedUrlSecret?: string;
  aiProviderMode?: "auto" | "mock" | "gemini";
  geminiApiKey?: string;
  geminiModel?: string;
  customAiProvider?: AIProvider;
  customOcrProvider?: OCRProvider;
  onPasswordReset?: (
    notification: PasswordResetNotification,
  ) => Promise<void> | void;
  onInvitationCreated?: (
    notification: InvitationNotification,
  ) => Promise<void> | void;
}

function wireServices(deps: {
  auditRepo: AuditRepository;
  identityRepo: IdentityRepository;
  sessionRepo: SessionRepository;
  membershipRepo: MembershipRepository;
  storeRepo: StoreRepository;
  documentRepo: DocumentMetadataRepository;
  documentExtractionRepo: DocumentExtractionRepository;
  catalogRepo: CatalogRepository;
  inventoryRepo: InventoryRepository;
  customerRepo: CustomerRepository;
  orderRepo: OrderRepository;
  conversationRepo: ConversationRepository;
  aiUsageRepo: AiUsageRepository;
  storageBackend: ObjectStorageBackend;
  db: DatabaseHandle | null;
  options: AppContainerOptions;
}) {
  const auditService = new AuditService(deps.auditRepo);

  const identityService = new IdentityService(
    deps.identityRepo,
    deps.sessionRepo,
    deps.membershipRepo,
    deps.storeRepo,
    auditService,
    deps.options.onPasswordReset,
  );

  const storeService = new StoreService(
    deps.storeRepo,
    deps.membershipRepo,
    deps.identityRepo,
    deps.sessionRepo,
    auditService,
    deps.options.onInvitationCreated,
  );

  const storageService = new PrivateStorageService(
    deps.documentRepo,
    deps.storageBackend,
    auditService,
  );

  const catalogService = new CatalogService(deps.catalogRepo, auditService);
  const inventoryService = new InventoryService(
    deps.inventoryRepo,
    deps.catalogRepo,
    deps.identityRepo,
    auditService,
  );
  const customerService = new CustomerService(deps.customerRepo, auditService);
  const orderService = new OrderService(
    deps.orderRepo,
    deps.customerRepo,
    deps.catalogRepo,
    deps.inventoryRepo,
    deps.identityRepo,
    auditService,
  );

  const aiGateway = new AIProviderGateway(deps.aiUsageRepo, auditService, {
    mode: deps.options.aiProviderMode ?? "mock",
    geminiApiKey: deps.options.geminiApiKey,
    geminiModel: deps.options.geminiModel,
    customProvider: deps.options.customAiProvider,
  });

  const conversationEngine = new ConversationEngine(
    deps.conversationRepo,
    aiGateway,
    deps.aiUsageRepo,
    deps.customerRepo,
    catalogService,
    inventoryService,
    orderService,
    auditService,
  );

  const ocrProvider: OCRProvider =
    deps.options.customOcrProvider ?? new MockOCRProvider();

  const documentWorkflowService = new DocumentWorkflowService(
    deps.documentRepo,
    deps.documentExtractionRepo,
    deps.storageBackend,
    ocrProvider,
    deps.orderRepo,
    deps.inventoryRepo,
    auditService,
  );

  const guards = createAuthGuards({
    identityService,
    membershipRepo: deps.membershipRepo,
    storeRepo: deps.storeRepo,
    audit: auditService,
  });

  return {
    db: deps.db,
    auditRepo: deps.auditRepo,
    auditService,
    identityRepo: deps.identityRepo,
    sessionRepo: deps.sessionRepo,
    membershipRepo: deps.membershipRepo,
    storeRepo: deps.storeRepo,
    documentRepo: deps.documentRepo,
    documentExtractionRepo: deps.documentExtractionRepo,
    catalogRepo: deps.catalogRepo,
    inventoryRepo: deps.inventoryRepo,
    customerRepo: deps.customerRepo,
    orderRepo: deps.orderRepo,
    conversationRepo: deps.conversationRepo,
    aiUsageRepo: deps.aiUsageRepo,
    storageBackend: deps.storageBackend,
    identityService,
    storeService,
    storageService,
    documentWorkflowService,
    ocrProvider,
    catalogService,
    inventoryService,
    customerService,
    orderService,
    aiGateway,
    conversationEngine,
    guards,
    async close() {
      if (deps.db) {
        await deps.db.close();
      }
    },
  };
}

function createMemoryRepos() {
  const inventoryRepo = new InMemoryInventoryRepository();
  const catalogRepo = new InMemoryCatalogRepository(
    async (storeId, variantId) => {
      await inventoryRepo.ensureBalanceRow("system", storeId, variantId);
    },
  );
  const customerRepo = new InMemoryCustomerRepository();
  const orderRepo = new InMemoryOrderRepository(inventoryRepo);
  const conversationRepo = new InMemoryConversationRepository();
  const aiUsageRepo = new InMemoryAiUsageRepository();
  return {
    auditRepo: new InMemoryAuditRepository(),
    identityRepo: new InMemoryIdentityRepository(),
    sessionRepo: new InMemorySessionRepository(),
    membershipRepo: new InMemoryMembershipRepository(),
    storeRepo: new InMemoryStoreRepository(),
    documentRepo: new InMemoryDocumentRepository(),
    documentExtractionRepo: new InMemoryDocumentExtractionRepository(),
    catalogRepo,
    inventoryRepo,
    customerRepo,
    orderRepo,
    conversationRepo,
    aiUsageRepo,
  };
}

export function createAppContainer(options: AppContainerOptions = {}) {
  return wireServices({
    ...createMemoryRepos(),
    storageBackend: new LocalPrivateObjectStorage(
      options.storageLocalDir ?? ".data/storage-test",
      options.storageSignedUrlSecret,
    ),
    db: null,
    options,
  });
}

export async function createPersistentAppContainer(
  env: ServerEnv = getServerEnv(),
  options: AppContainerOptions = {},
) {
  const resolvedOptions: AppContainerOptions = {
    aiProviderMode: options.aiProviderMode ?? env.AI_PROVIDER_MODE,
    geminiApiKey: options.geminiApiKey ?? env.GEMINI_API_KEY,
    geminiModel: options.geminiModel ?? env.GEMINI_MODEL,
    ...options,
  };

  const storageBackend: ObjectStorageBackend =
    env.STORAGE_DRIVER === "supabase" &&
    env.SUPABASE_URL &&
    env.SUPABASE_SERVICE_ROLE_KEY
      ? new SupabasePrivateObjectStorage(
          env.SUPABASE_URL,
          env.SUPABASE_SERVICE_ROLE_KEY,
        )
      : new LocalPrivateObjectStorage(
          options.storageLocalDir ?? env.STORAGE_LOCAL_DIR,
          options.storageSignedUrlSecret ?? env.STORAGE_SIGNED_URL_SECRET,
        );

  if (env.DB_DRIVER === "memory") {
    return wireServices({
      ...createMemoryRepos(),
      storageBackend,
      db: null,
      options: resolvedOptions,
    });
  }

  const db =
    env.DB_DRIVER === "postgres" && env.DATABASE_URL
      ? createPostgresDatabase(env.DATABASE_URL)
      : await createPGliteDatabase(env.PGLITE_DATA_DIR);

  try {
    await runMigrations(db);
  } catch (error) {
    await db.close();
    throw error;
  }

  return wireServices({
    auditRepo: new PgAuditRepository(db),
    identityRepo: new PgIdentityRepository(db),
    sessionRepo: new PgSessionRepository(db),
    membershipRepo: new PgMembershipRepository(db),
    storeRepo: new PgStoreRepository(db),
    documentRepo: new PgDocumentRepository(db),
    documentExtractionRepo: new PgDocumentExtractionRepository(db),
    catalogRepo: new PgCatalogRepository(db),
    inventoryRepo: new PgInventoryRepository(db),
    customerRepo: new PgCustomerRepository(db),
    orderRepo: new PgOrderRepository(db),
    conversationRepo: new PgConversationRepository(db),
    aiUsageRepo: new PgAiUsageRepository(db),
    storageBackend,
    db,
    options: resolvedOptions,
  });
}

export type AppContainer = ReturnType<typeof createAppContainer>;
