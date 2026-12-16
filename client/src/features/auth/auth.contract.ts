import { z } from 'zod';

const roleCodeSchema = z.enum(['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'VIEWER', 'TEAM_LEADER']);

export const authUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().nullable(),
  roleCode: roleCodeSchema,
  roleName: z.string(),
  permissions: z.array(z.string()),
  hasPassword: z.boolean().optional(),
});

export const loginResponseSchema = z.object({
  accessToken: z.string().min(1),
  user: authUserSchema,
});

export const authConfigSchema = z.object({
  sso: z.discriminatedUnion('enabled', [
    z.object({ enabled: z.literal(false) }),
    z.object({ enabled: z.literal(true), clientId: z.string(), tenantId: z.string(), authority: z.string() }),
  ]),
  passwordLogin: z.object({ enabled: z.boolean() }),
});

export type AuthUser = z.infer<typeof authUserSchema>;
export type RoleCode = AuthUser['roleCode'];
export type LoginResp = z.infer<typeof loginResponseSchema>;
export type AuthConfig = z.infer<typeof authConfigSchema>;
