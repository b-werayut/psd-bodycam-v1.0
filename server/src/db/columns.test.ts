import { getTableConfig, pgTable } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import { bindUsersIdColumn, pkId, userRef } from './columns';

it('resolves a user foreign key only after the schema registers the users table', () => {
  const actors = pgTable('actors_fixture', { userId: userRef('UserId') });
  const [key] = getTableConfig(actors).foreignKeys;
  expect(() => key.reference()).toThrow('schema.ts did not call bindUsersIdColumn()');

  const users = pgTable('users_fixture', { id: pkId() });
  bindUsersIdColumn(() => users.id);
  expect(key.reference()).toMatchObject({ columns: [actors.userId], foreignColumns: [users.id] });
});
