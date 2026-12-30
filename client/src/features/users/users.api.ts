import { z } from 'zod';

import { api } from '@/lib/apiClient';
import { pagedSchema } from '@/lib/paged';

export const USER_STATUS = { ACTIVE: 1, INACTIVE: 2, LOCKED: 3 } as const;

const actionSchema = z.enum([
  'edit',
  'suspend',
  'restore',
  'delete',
  'reset-access',
  'manage-devices',
  'unlock-self-service',
  'issue-setup-code',
]);
const passwordSetupSchema = z.object({
  state: z.enum(['set', 'pending', 'expired', 'none']),
  expiresAt: z.string().nullable(),
  requestedAt: z.string().nullable().default(null),
});
const mobileAccessSchema = z.object({
  state: z.enum(['pending', 'active', 'unbound']),
  boundDeviceCount: z.number().int().nonnegative(),
  lastBoundAt: z.string().nullable(),
  lastSelfResetAt: z.string().nullable(),
  selfServiceLocked: z.boolean(),
  pendingActivationRequestId: z.string().nullable(),
});
const userSchema = z.object({
  id: z.string(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  roleId: z.string(),
  roleCode: z.string(),
  roleName: z.string(),
  status: z.number().int(),
  lastLoginAt: z.string().nullable(),
  azureLinked: z.boolean(),
  ssoEnabled: z.boolean().default(false),
  bookingEmployeeRef: z.string().nullable(),
  employeeCode: z.string().nullable().default(null),
  mobileAccess: mobileAccessSchema.nullable().default(null),
  passwordSetup: passwordSetupSchema.nullable().default(null),
  hasPassword: z.boolean().default(false),
  availableActions: z.array(actionSchema).default([]),
});
const createdUserSchema = userSchema.extend({
  setupCode: z.string().nullable().default(null),
  setupCodeExpiresAt: z.string().nullable().default(null),
});
const issuedSetupCodeSchema = z.object({ setupCode: z.string(), setupCodeExpiresAt: z.string() });
const userPageSchema = pagedSchema(userSchema);
const roleSchema = z.object({ id: z.string(), code: z.string(), name: z.string(), isSystem: z.boolean() });
const roleListSchema = z.object({
  data: z.array(roleSchema),
  total: z.number().int().nonnegative(),
  reservedPermissions: z.array(z.string()).default([]),
});

const activationRequestSchema = z.object({
  id: z.string(),
  userId: z.string(),
  displayName: z.string(),
  employeeCode: z.string().nullable(),
  phoneMasked: z.string().nullable(),
  deviceName: z.string().nullable(),
  platform: z.number().int().nullable(),
  createdAt: z.string(),
});
const activationRequestListSchema = z.object({
  data: z.array(activationRequestSchema),
  awaitingCode: z.array(activationRequestSchema).default([]),
});

const setupCodeRequestSchema = z.object({
  userId: z.string(),
  username: z.string(),
  displayName: z.string(),
  roleName: z.string(),
  requestedAt: z.string(),
});

export type UserAction = z.infer<typeof actionSchema>;
export type MobileAccessView = z.infer<typeof mobileAccessSchema>;
export type PasswordSetupView = z.infer<typeof passwordSetupSchema>;
export type CreatedUser = z.infer<typeof createdUserSchema>;
export type IssuedSetupCode = z.infer<typeof issuedSetupCodeSchema>;
export type ActivationRequest = z.infer<typeof activationRequestSchema>;
export type SetupCodeRequest = z.infer<typeof setupCodeRequestSchema>;
export type ActivationRequestLists = z.infer<typeof activationRequestListSchema>;
export type UserRow = z.infer<typeof userSchema>;
export type RoleRow = z.infer<typeof roleSchema>;
export type RolesResponse = Awaited<ReturnType<typeof rolesApi.list>>;

export type UserAccountType = 'mobile' | 'web';
export type UserQuery = {
  page: number;
  pageSize: number;
  q?: string | undefined;
  accountType?: UserAccountType | undefined;
};

export type CreateUserPayload = {
  username: string;
  firstName: string;
  lastName: string;
  roleCode: string;
  email?: string;
  phone?: string;
  password?: string;
  azureObjectId?: string;
  bookingEmployeeRef?: string;
  employeeCode: string;
};

export type UpdateUserPayload = {
  username?: string;
  firstName?: string;
  lastName?: string;
  email?: string | null;
  phone?: string | null;
  roleCode?: string;
  password?: string;
  azureObjectId?: string | null;
  ssoEnabled?: boolean;
  bookingEmployeeRef?: string | null;
  employeeCode?: string | null;
};

const conflictReasonSchema = z.enum([
  'boundToAnotherAzureAccount',
  'duplicateUpnFromEntra',
  'ambiguousLocalMatch',
  'emailTakenOnApply',
  'unknown',
]);
const directoryUserSchema = z.object({
  id: z.string(),
  userPrincipalName: z.string(),
  displayName: z.string().nullable(),
  mail: z.string().nullable(),
  mobilePhone: z.string().nullable(),
  accountEnabled: z.boolean().nullable(),
  userType: z.string().nullable(),
  givenName: z.string().nullable().optional(),
  surname: z.string().nullable().optional(),
  businessPhones: z.array(z.string()).optional(),
  jobTitle: z.string().nullable().optional(),
  department: z.string().nullable().optional(),
  companyName: z.string().nullable().optional(),
  officeLocation: z.string().nullable().optional(),
  employeeId: z.string().nullable().optional(),
  employeeType: z.string().nullable().optional(),
  onPremisesSamAccountName: z.string().nullable().optional(),
  createdDateTime: z.string().nullable().optional(),
});
const syncUpdateSchema = z.object({
  userId: z.string(),
  username: z.string(),
  upn: z.string(),
  patch: z.partialRecord(z.enum(['AzureObjectId', 'Email', 'FirstName', 'LastName', 'Phone']), z.string()),
  keptLocal: z.array(z.string()),
});
const syncConflictSchema = z.object({
  upn: z.string(),
  username: z.string(),
  reason: z.string().pipe(conflictReasonSchema.catch('unknown')),
  detail: z.string(),
});
const count = z.number().int().nonnegative();
const syncResultSchema = z.object({
  dryRun: z.boolean(),
  entraTotal: count,
  entraFetched: count,
  entraDroppedByDomain: count,
  filteredAtGraph: z.boolean(),
  allowedDomains: z.array(z.string()),
  domainFilteredAtGraph: z.boolean(),
  domainField: z.string(),
  applied: count,
  unchanged: count,
  updates: z.array(syncUpdateSchema),
  missingInSystem: z.array(z.object({ upn: z.string(), displayName: z.string().nullable(), oid: z.string() })),
  notInEntra: z.array(z.object({ username: z.string(), email: z.string().nullable() })),
  conflicts: z.array(syncConflictSchema),
  entraUsers: z.array(directoryUserSchema),
  entraFields: z.array(z.string()),
});

export type EntraSyncConflictReason = z.infer<typeof conflictReasonSchema>;
export type EntraDirectoryUser = z.infer<typeof directoryUserSchema>;
export type EntraSyncUpdate = z.infer<typeof syncUpdateSchema>;
export type EntraSyncConflict = z.infer<typeof syncConflictSchema>;
export type EntraSyncResult = z.infer<typeof syncResultSchema>;

export type EntraSyncPayload = { dryRun: boolean; matchByUsername?: boolean };

const rolePermissionsSchema = z.object({ data: z.array(z.string()), total: count });

export const usersApi = {
  list: (query: UserQuery) =>
    api
      .get<unknown>('/users', {
        params: {
          page: query.page,
          pageSize: query.pageSize,
          ...(query.q ? { q: query.q } : {}),
          ...(query.accountType ? { accountType: query.accountType } : {}),
        },
      })
      .then(({ data }) => userPageSchema.parse(data)),
  create: (payload: CreateUserPayload) =>
    api.post<unknown>('/users', payload).then(({ data }) => createdUserSchema.parse(data)),
  update: (id: string, payload: UpdateUserPayload) =>
    api.patch<unknown>(`/users/${id}`, payload).then(({ data }) => userSchema.parse(data)),
  setAccess: async (id: string, enabled: boolean): Promise<void> => {
    await api.patch<unknown>(`/users/${id}/access`, { enabled });
  },
  remove: async (id: string): Promise<void> => {
    await api.delete<unknown>(`/users/${id}`);
  },
  resetAccess: (id: string) =>
    api.post<unknown>(`/users/${id}/reset-access`).then(({ data }) => userSchema.parse(data)),
  issueSetupCode: (id: string) =>
    api.post<unknown>(`/users/${id}/setup-code`).then(({ data }) => issuedSetupCodeSchema.parse(data)),
  unlockSelfService: (id: string) =>
    api.post<unknown>(`/users/${id}/unlock-self-service`).then(({ data }) => userSchema.parse(data)),
  activationRequests: () =>
    api.get<unknown>('/users/activation-requests').then(({ data }) => activationRequestListSchema.parse(data)),
  approveActivation: async (id: string): Promise<void> => {
    await api.post<unknown>(`/users/activation-requests/${id}/approve`);
  },
  rejectActivation: async (id: string): Promise<void> => {
    await api.post<unknown>(`/users/activation-requests/${id}/reject`);
  },
  setupCodeRequests: () =>
    api.get<unknown>('/users/setup-code-requests').then(({ data }) => z.array(setupCodeRequestSchema).parse(data)),
  dismissSetupCodeRequest: async (userId: string): Promise<void> => {
    await api.post<unknown>(`/users/setup-code-requests/${userId}/dismiss`);
  },
  entraDirectory: () =>
    api.get<unknown>('/users/entra-directory').then(({ data }) => syncResultSchema.parse(data)),
  syncEntra: (payload: EntraSyncPayload) =>
    api.post<unknown>('/users/sync-entra', payload).then(({ data }) => syncResultSchema.parse(data)),
};

export const rolesApi = {
  list: () =>
    api
      .get<unknown>('/roles')
      .then(({ data }) => {
        const { data: roles, reservedPermissions } = roleListSchema.parse(data);
        return { roles, reservedPermissions };
      }),
  permissions: (id: string) =>
    api.get<unknown>(`/roles/${id}/permissions`).then(({ data }) => rolePermissionsSchema.parse(data).data),
  savePermissions: async (id: string, permissions: string[]): Promise<void> => {
    await api.put<unknown>(`/roles/${id}/permissions`, { permissions });
  },
};
