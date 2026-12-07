import { z } from 'zod';

import { api } from '@/lib/apiClient';

export const VALUE_TYPE = { STRING: 1, INT: 2, BOOL: 3 } as const;

const itemSchema = z.object({
  key: z.string(),
  value: z.string(),
  valueType: z.number().int(),
  description: z.string(),
  min: z.number().nullable().optional(),
  max: z.number().nullable().optional(),
});
const groupSchema = z.object({ category: z.string(), items: z.array(itemSchema) });
const settingsSchema = z.object({ groups: z.array(groupSchema), total: z.number().int().nonnegative() });

export type SettingItem = z.infer<typeof itemSchema>;
export type SettingGroup = z.infer<typeof groupSchema>;
export type SettingsResponse = z.infer<typeof settingsSchema>;

export const SETTINGS_KEY = ['settings'] as const;

export const settingsApi = {
  list: () => api.get<unknown>('/settings').then(({ data }) => settingsSchema.parse(data)),
  update: (key: string, value: string) =>
    api.patch<unknown>(`/settings/${encodeURIComponent(key)}`, { value }).then(({ data }) => itemSchema.parse(data)),
};
