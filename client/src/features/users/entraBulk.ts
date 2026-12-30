import type { TranslationKey } from '@/i18n/locales/th';
import type { EntraDirectoryRow } from './entraSync';
import {
  toCreatePayload,
  userFormFromEntra,
  validateUserForm,
  type UserFormErrors,
  type UserFormValues,
} from './userForm';
import type { CreateUserPayload } from './users.api';

export const BULK_MAX = 50;

export type BulkSkipReason = 'notMissing' | 'usernameEmpty' | 'duplicateUsername';

const SKIP_KEY: Record<BulkSkipReason, TranslationKey> = {
  notMissing: 'users.entraSync.bulk.skip.notMissing',
  usernameEmpty: 'users.entraSync.bulk.skip.usernameEmpty',
  duplicateUsername: 'users.entraSync.bulk.skip.duplicateUsername',
};

export function bulkSkipKey(reason: BulkSkipReason): TranslationKey {
  return SKIP_KEY[reason];
}

export type BulkCandidate = {
  upn: string;
  oid: string;
  displayName: string | null;
  values: UserFormValues;
  skip?: BulkSkipReason;
};

export function planBulkCreate(rows: EntraDirectoryRow[]): BulkCandidate[] {
  const seen = new Set<string>();
  return rows.map((row) => {
    const values = userFormFromEntra({
      upn: row.userPrincipalName,
      displayName: row.displayName,
      givenName: row.givenName,
      surname: row.surname,
      mobilePhone: row.mobilePhone,
      businessPhones: row.businessPhones,
      employeeId: row.employeeId,
      mail: row.mail,
      oid: row.id,
    });
    const base: BulkCandidate = {
      upn: row.userPrincipalName,
      oid: row.id,
      displayName: row.displayName,
      values,
    };
    if (row.status !== 'missing') return { ...base, skip: 'notMissing' };
    if (!values.username) return { ...base, skip: 'usernameEmpty' };

    const username = values.username.toLowerCase();
    if (seen.has(username)) return { ...base, skip: 'duplicateUsername' };
    seen.add(username);
    return base;
  });
}

export function bulkCreatable(plan: BulkCandidate[]): BulkCandidate[] {
  return plan.filter((candidate) => !candidate.skip);
}

export type BulkAssignment = { roleCode: string };

export function bulkPayload(candidate: BulkCandidate, assignment: BulkAssignment): CreateUserPayload {
  return toCreatePayload({ ...candidate.values, password: '', roleCode: assignment.roleCode });
}

export function bulkFieldErrors(candidate: BulkCandidate, { roleCode }: BulkAssignment): UserFormErrors {
  return validateUserForm({ ...candidate.values, roleCode }, { requireEmployeeCode: true, requirePhone: true });
}

export function canSubmitBulk(plan: BulkCandidate[], assignment: BulkAssignment): boolean {
  const creatable = bulkCreatable(plan);
  return Boolean(assignment.roleCode) && creatable.length > 0 && creatable.length <= BULK_MAX &&
    creatable.every((candidate) => {
      const errors = bulkFieldErrors(candidate, assignment);
      return !errors.employeeCode && !errors.phone;
    });
}

export type BulkOutcome = {
  oid: string;
  upn: string;
  username: string;
  ok: boolean;
  error?: string;
};

export function bulkSummary(outcomes: BulkOutcome[]): { created: number; failed: number } {
  return {
    created: outcomes.filter((outcome) => outcome.ok).length,
    failed: outcomes.filter((outcome) => !outcome.ok).length,
  };
}
