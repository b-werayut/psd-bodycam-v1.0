import { bigint, boolean, timestamp, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { sql, type SQL } from 'drizzle-orm';
import type { UserId } from './ids';

export const pkId = <Id extends bigint = bigint>() => bigint('Id', { mode: 'bigint' }).$type<Id>().primaryKey().generatedAlwaysAsIdentity();

export const fk = <Id extends bigint>(name: string) => bigint(name, { mode: 'bigint' }).$type<Id>();

export const ref = <Id extends bigint>(name: string, target: () => AnyPgColumn): ReturnType<typeof fk<Id>> => fk<Id>(name).references(target);

export const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const createdAt = () => tstz('CreatedAt').notNull().defaultNow();

export const updatedAt = () =>
  tstz('UpdatedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

let usersIdColumn: (() => AnyPgColumn) | undefined;

export function bindUsersIdColumn(get: () => AnyPgColumn): void {
  usersIdColumn = get;
}

export const userRef = (name: string) =>
  ref<UserId>(name, () => {
    if (!usersIdColumn) throw new Error('columns.ts: schema.ts did not call bindUsersIdColumn()');
    return usersIdColumn();
  });

export const auditActor = () => ({ CreatedBy: userRef('CreatedBy'), UpdatedBy: userRef('UpdatedBy') });

export const softDelete = () => ({
  IsDeleted: boolean('IsDeleted').notNull().default(false),
  DeletedAt: tstz('DeletedAt'),
  DeletedBy: userRef('DeletedBy'),
});

export const notDeleted = (t: { IsDeleted: unknown }): SQL => sql`${t.IsDeleted} = false`;
