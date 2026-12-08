import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { QueryNotificationsDto } from './query-notifications.dto';

describe('QueryNotificationsDto', () => {
  it.each([['true', true], ['false', false]])('reads unreadOnly=%s as a boolean', (raw, parsed) => {
    const dto = plainToInstance(QueryNotificationsDto, { unreadOnly: raw });
    expect(dto.unreadOnly).toBe(parsed);
    expect(validateSync(dto)).toEqual([]);
  });

  it('rejects an unreadOnly value that is not true or false', () => {
    const dto = plainToInstance(QueryNotificationsDto, { unreadOnly: 'yes' });
    expect(dto.unreadOnly).toBe('yes');
    expect(validateSync(dto).map((error) => error.property)).toEqual(['unreadOnly']);
  });
});
