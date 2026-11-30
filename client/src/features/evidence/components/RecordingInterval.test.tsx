import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '@/test/renderPage';
import { RecordingInterval } from './RecordingInterval';

describe('RecordingInterval', () => {
  it('separates the date from a precise time interval without a to label', () => {
    const { container } = renderWithProviders(<RecordingInterval range={{ startAt: '2026-11-30T17:02:32Z', endAt: '2026-11-30T17:13:56Z' }} />);
    expect(container).toHaveTextContent('1 ธ.ค. 2569');
    expect(container).toHaveTextContent('00:02:32 – 00:13:56');
    expect(container).not.toHaveTextContent('ถึง');
  });

  it('shows both dates for a segment crossing midnight', () => {
    const { container } = renderWithProviders(<RecordingInterval range={{ startAt: '2026-11-30T16:55:00Z', endAt: '2026-11-30T17:05:00Z' }} />);
    expect(container).toHaveTextContent('30 พ.ย. 2569 – 1 ธ.ค. 2569');
    expect(container).toHaveTextContent('23:55:00 – 00:05:00');
  });
});
