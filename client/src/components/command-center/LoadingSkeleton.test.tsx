import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AsyncState } from './AsyncState';
import { DataPanel } from './DataPanel';
import { EntitySummary } from './EntitySummary';
import { LoadingSkeleton, type LoadingSkeletonVariant } from './LoadingSkeleton';

describe('LoadingSkeleton', () => {
  it.each<[LoadingSkeletonVariant, boolean]>([
    ['map', true],
    ['media', true],
    ['detail', false],
    ['page', false],
  ])('renders the %s layout', (variant, edgeToEdge) => {
    render(<LoadingSkeleton loadingLabel="กำลังโหลด" variant={variant} />);
    const status = screen.getByRole('status', { name: 'กำลังโหลด' });
    expect(status).toHaveAttribute('data-loading-layout', variant);
    expect(status.classList.contains('p-0')).toBe(edgeToEdge);
    expect(status.querySelector('.aspect-video') !== null).toBe(variant === 'media');
  });
});

describe('command center optional parts', () => {
  it('shows the leading slot and hides an empty identifier and meta', () => {
    render(<EntitySummary label="กล้อง" title="BWC-01" leading={<span>ไอคอน</span>} />);
    const group = screen.getByRole('group', { name: 'กล้อง' });
    expect(group).toHaveTextContent('ไอคอนBWC-01');
    expect(group.querySelector('.font-mono')).toBeNull();
  });

  it('makes the panel title focusable when a title ref is given', () => {
    const titleRef = createRef<HTMLHeadingElement>();
    render(
      <DataPanel title="ใบงาน" titleRef={titleRef}>
        <p>เนื้อหา</p>
      </DataPanel>,
    );
    expect(titleRef.current).toHaveAttribute('tabindex', '-1');
    expect(titleRef.current).toHaveClass('scroll-mt-24');
  });

  it('shows an error without a description', () => {
    render(
      <AsyncState
        state="error"
        loadingLabel="กำลังโหลด"
        emptyTitle="ว่าง"
        filteredEmptyTitle="ไม่พบ"
        errorTitle="โหลดไม่สำเร็จ"
        retryLabel="ลองใหม่"
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('โหลดไม่สำเร็จ');
    expect(alert.querySelector('h5 + div')).toBeNull();
  });
});
