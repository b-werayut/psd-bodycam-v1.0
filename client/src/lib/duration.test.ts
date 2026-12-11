import { describe, expect, it } from 'vitest';

import { formatDuration } from './duration';

describe('formatDuration', () => {
  it('under an hour: whole minutes, never 0', () => {
    expect(formatDuration(10, 'th')).toMatch(/^1\sนาที$/);
    expect(formatDuration(90, 'th')).toMatch(/^2\sนาที$/);
    expect(formatDuration(59 * 60, 'th')).toMatch(/^59\sนาที$/);
    expect(formatDuration(600, 'en')).toMatch(/^10\smins$/);
  });

  it('an hour and over: hours, then the minutes left', () => {
    expect(formatDuration(23 * 3600 + 59 * 60, 'th')).toMatch(/^23\sชม\.\s59\sนาที$/);
    expect(formatDuration(90 * 60, 'en')).toMatch(/^1\shr\s30\smins$/);
  });

  it('a day and over: days, then the hours and minutes left', () => {
    expect(formatDuration(9709 * 60, 'th')).toMatch(/^6\sวัน\s17\sชม\.\s49\sนาที$/);
    expect(formatDuration(2 * 86400 + 3 * 3600, 'en')).toMatch(/^2\sdays\s3\shrs$/);
  });

  it('parts that are zero are left out', () => {
    expect(formatDuration(86400, 'th')).toMatch(/^1\sวัน$/);
    expect(formatDuration(86400 + 5 * 60, 'th')).toMatch(/^1\sวัน\s5\sนาที$/);
  });

  it('whole hours drop the minutes, also after rounding', () => {
    expect(formatDuration(3600, 'th')).toMatch(/^1\sชม\.$/);
    expect(formatDuration(3570, 'th')).toMatch(/^1\sชม\.$/);
    expect(formatDuration(2 * 3600, 'en')).toMatch(/^2\shrs$/);
  });
});
