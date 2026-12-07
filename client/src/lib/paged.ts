import { z } from 'zod';

export type Paged<T> = { data: T[]; page: number; pageSize: number; total: number };

export function pagedSchema<Item extends z.ZodType>(item: Item) {
  return z.object({
    data: z.array(item),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    total: z.number().int().nonnegative(),
  });
}
