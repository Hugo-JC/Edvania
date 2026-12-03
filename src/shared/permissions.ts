import type { StoreRole } from "./constants.ts";

export const PERMISSIONS = [
  "store:read",
  "store:update",
  "store:archive",
  "members:read",
  "members:manage",
  "members:manage_owner",
  "catalog:read",
  "catalog:write",
  "inventory:read",
  "inventory:move",
  "inventory:adjust",
  "customers:read",
  "customers:write",
  "customers:export_delete",
  "orders:read",
  "orders:create",
  "orders:approve",
  "orders:complete",
  "conversations:read",
  "conversations:reply",
  "conversations:central_command",
  "documents:read_financial",
  "documents:upload",
  "documents:review",
  "documents:confirm_payment",
  "whatsapp:read",
  "whatsapp:manage",
  "usage:read",
  "audit:read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<StoreRole, readonly Permission[]> = {
  owner: PERMISSIONS,
  manager: [
    "store:read",
    "store:update",
    "members:read",
    "catalog:read",
    "catalog:write",
    "inventory:read",
    "inventory:move",
    "inventory:adjust",
    "customers:read",
    "customers:write",
    "orders:read",
    "orders:create",
    "orders:approve",
    "orders:complete",
    "conversations:read",
    "conversations:reply",
    "conversations:central_command",
    "documents:read_financial",
    "documents:upload",
    "documents:review",
    "documents:confirm_payment",
    "whatsapp:read",
    "usage:read",
    "audit:read",
  ],
  staff: [
    "store:read",
    "catalog:read",
    "inventory:read",
    "inventory:move",
    "customers:read",
    "customers:write",
    "orders:read",
    "orders:create",
    "conversations:read",
    "conversations:reply",
    "conversations:central_command",
    "documents:upload",
    "whatsapp:read",
  ],
  viewer: [
    "store:read",
    "catalog:read",
    "inventory:read",
    "customers:read",
    "orders:read",
    "conversations:read",
    "conversations:central_command",
  ],
};

export function getPermissionsForRole(role: StoreRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function roleHasPermission(
  role: StoreRole,
  permission: Permission,
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
