import { describe, expect, it } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { TeamScopeService } from './team-scope.service';

describe('TeamScopeService.cameraIdsByOwner', () => {
  it('no owners means no query and no cameras', async () => {
    expect(await new TeamScopeService({} as DrizzleDB).cameraIdsByOwner([])).toEqual(new Map());
  });
});
