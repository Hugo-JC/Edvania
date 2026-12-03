import { z } from "zod";
import {
  isValidIanaTimezone,
  storeSettingsSchema,
} from "./catalog-inventory-schemas.ts";
import { STORE_ROLES } from "./constants.ts";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Email inválido.")
  .max(254, "Email demasiado longo.");

export const passwordSchema = z
  .string()
  .min(8, "A palavra-passe deve ter pelo menos 8 caracteres.")
  .max(128, "Palavra-passe demasiado longa.");

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, "O nome deve ter pelo menos 2 caracteres.")
  .max(100, "Nome demasiado longo.");

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Palavra-passe obrigatória.").max(128),
});

export const passwordResetRequestSchema = z.object({
  email: emailSchema,
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().trim().min(16, "Token de recuperação inválido.").max(256),
  newPassword: passwordSchema,
});

export const activeStoreSchema = z.object({
  storeId: z.string().uuid("Identificador de loja inválido."),
});

export const createStoreSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nome da loja deve ter pelo menos 2 caracteres.")
    .max(120, "Nome da loja demasiado longo."),
  timezone: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .refine(isValidIanaTimezone, {
      message: "Fuso horário IANA inválido.",
    })
    .default("Africa/Luanda"),
});

export const updateStoreSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Nome da loja deve ter pelo menos 2 caracteres.")
      .max(120)
      .optional(),
    timezone: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .refine(isValidIanaTimezone, {
        message: "Fuso horário IANA inválido.",
      })
      .optional(),
    settings: storeSettingsSchema.partial().optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.timezone !== undefined ||
      data.settings !== undefined,
    {
      message: "Indique pelo menos um campo para atualizar.",
    },
  );

export const inviteMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(STORE_ROLES),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(STORE_ROLES),
});

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(16, "Token de convite inválido.").max(256),
});
