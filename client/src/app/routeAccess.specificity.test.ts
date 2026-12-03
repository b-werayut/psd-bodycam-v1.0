import { afterEach, describe, expect, it } from 'vitest';

import { accessForPath, ROUTE_ACCESS, type RouteAccess } from './routeAccess';

const table = ROUTE_ACCESS as Record<string, RouteAccess>;
const extraKeys: string[] = [];

function addPattern(pattern: string, access: RouteAccess) {
  table[pattern] = access;
  extraKeys.push(pattern);
}

afterEach(() => {
  for (const key of extraKeys.splice(0)) delete table[key];
});

describe('accessForPath specificity', () => {
  it('keeps the literal match when a later parameter pattern scores lower', () => {
    const wildcard = { anyOf: ['wildcard'] };
    addPattern(':section/history', wildcard);

    expect(accessForPath('/tracking/history')).toBe(ROUTE_ACCESS['tracking/history']);
    expect(accessForPath('/audit/history')).toBe(wildcard);
  });

  it('prefers a later literal pattern over an earlier parameter pattern', () => {
    const literal = { anyOf: ['literal'] };
    addPattern('work-orders/new', literal);

    expect(accessForPath('/work-orders/new')).toBe(literal);
    expect(accessForPath('/work-orders/42')).toBe(ROUTE_ACCESS['work-orders/:id']);
  });

  it('returns undefined for the root path', () => {
    expect(accessForPath('/')).toBeUndefined();
  });
});
