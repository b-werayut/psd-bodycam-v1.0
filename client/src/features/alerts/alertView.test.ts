import { describe, expect, it } from 'vitest';

import { parseAlertStatus, parseAlertView, parsePage, severityTone } from './alertView';

describe('parseAlertStatus', () => {
  it('accepts the three known statuses', () => {
    expect(parseAlertStatus('1')).toBe(1);
    expect(parseAlertStatus('2')).toBe(2);
    expect(parseAlertStatus('3')).toBe(3);
  });

  it('falls back to new for anything else', () => {
    expect(parseAlertStatus('abc')).toBe(1);
    expect(parseAlertStatus('4')).toBe(1);
    expect(parseAlertStatus('')).toBe(1);
    expect(parseAlertStatus(null)).toBe(1);
    expect(parseAlertStatus('toString')).toBe(1);
  });
});

describe('parseAlertView', () => {
  it('opens the requests only for those who may see them', () => {
    expect(parseAlertView('requests', true)).toBe('requests');
    expect(parseAlertView('requests', false)).toBe(1);
  });

  it('reads a status as before', () => {
    expect(parseAlertView('2', true)).toBe(2);
  });
});

describe('severityTone', () => {
  it('maps critical, warning and info', () => {
    expect(severityTone(3)).toBe('destructive');
    expect(severityTone(2)).toBe('warning');
    expect(severityTone(1)).toBe('info');
  });

  it('treats an unknown severity as info', () => {
    expect(severityTone(9)).toBe('info');
  });
});

describe('parsePage', () => {
  it('accepts a positive whole page number', () => {
    expect(parsePage('3')).toBe(3);
  });

  it('falls back to the first page for anything else', () => {
    expect(parsePage(null)).toBe(1);
    expect(parsePage('0')).toBe(1);
    expect(parsePage('-2')).toBe(1);
    expect(parsePage('1.5')).toBe(1);
    expect(parsePage('x')).toBe(1);
  });
});
