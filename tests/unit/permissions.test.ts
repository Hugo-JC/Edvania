import { describe, expect, it } from "vitest";
import {
  getPermissionsForRole,
  PERMISSIONS,
  roleHasPermission,
} from "../../src/shared/permissions.ts";

describe("ROLE-PERMISSION-MATRIX aprovada", () => {
  it("concede todas as permissões ao Owner", () => {
    expect(getPermissionsForRole("owner")).toEqual([...PERMISSIONS]);
  });

  it("impede Manager de gerir membros, WhatsApp ou exportar/eliminar clientes", () => {
    expect(roleHasPermission("manager", "members:read")).toBe(true);
    expect(roleHasPermission("manager", "store:update")).toBe(true);
    expect(roleHasPermission("manager", "orders:approve")).toBe(true);
    expect(roleHasPermission("manager", "documents:read_financial")).toBe(true);

    expect(roleHasPermission("manager", "members:manage")).toBe(false);
    expect(roleHasPermission("manager", "members:manage_owner")).toBe(false);
    expect(roleHasPermission("manager", "whatsapp:manage")).toBe(false);
    expect(roleHasPermission("manager", "customers:export_delete")).toBe(false);
  });

  it("impede Staff de aprovar encomendas e de ler documentos financeiros", () => {
    expect(roleHasPermission("staff", "orders:create")).toBe(true);
    expect(roleHasPermission("staff", "documents:upload")).toBe(true);
    expect(roleHasPermission("staff", "inventory:move")).toBe(true);

    expect(roleHasPermission("staff", "orders:approve")).toBe(false);
    expect(roleHasPermission("staff", "documents:read_financial")).toBe(false);
    expect(roleHasPermission("staff", "documents:review")).toBe(false);
    expect(roleHasPermission("staff", "members:read")).toBe(false);
  });

  it("restringe Viewer a leitura e consulta sem mutações", () => {
    expect(roleHasPermission("viewer", "store:read")).toBe(true);
    expect(roleHasPermission("viewer", "inventory:read")).toBe(true);
    expect(roleHasPermission("viewer", "orders:read")).toBe(true);

    expect(roleHasPermission("viewer", "orders:create")).toBe(false);
    expect(roleHasPermission("viewer", "inventory:move")).toBe(false);
    expect(roleHasPermission("viewer", "store:update")).toBe(false);
    expect(roleHasPermission("viewer", "members:read")).toBe(false);
  });
});
