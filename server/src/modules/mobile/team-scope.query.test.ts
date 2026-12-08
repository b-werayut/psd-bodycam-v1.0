import { describe, expect, it } from 'vitest';
import type { DrizzleExecutor } from '../../db/db.types';
import { activeLeaderTeams } from './team-scope.query';

describe('activeLeaderTeams', () => {
  it('no users means no query and no teams', async () => {
    expect(await activeLeaderTeams({} as DrizzleExecutor, [])).toEqual(new Map());
  });
});
