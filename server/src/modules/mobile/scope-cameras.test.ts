import { describe, expect, it } from 'vitest';
import { scopedCameraIds } from './scope-cameras';

describe('scopedCameraIds', () => {
  it('open cameras are always in scope', () => {
    expect(scopedCameraIds({ myOpen: [7n, 3n], myPlanned: [], othersOpen: [3n] })).toEqual([3n, 7n]);
  });

  it('planned camera dropped when another team has it open', () => {
    expect(scopedCameraIds({ myOpen: [], myPlanned: [5n, 6n], othersOpen: [6n] })).toEqual([5n]);
  });

  it('no duplicates', () => {
    expect(scopedCameraIds({ myOpen: [3n], myPlanned: [3n], othersOpen: [] })).toEqual([3n]);
  });
});
