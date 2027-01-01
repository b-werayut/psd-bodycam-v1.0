import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger, type TabsVariant } from './tabs';

const NAMES = ['ใหม่', 'รับทราบแล้ว', 'ปิดแล้ว'];

function Example({ value = NAMES[0]!, variant, wrap }: { value?: string; variant?: TabsVariant; wrap?: boolean }) {
  return (
    <Tabs value={value}>
      <TabsList aria-label="สถานะ" {...(variant ? { variant } : {})} {...(wrap ? { wrap } : {})}>
        {NAMES.map((name) => <TabsTrigger key={name} value={name} {...(variant ? { variant } : {})}>{name}</TabsTrigger>)}
      </TabsList>
      <TabsContent value={value}>เนื้อหา {value}</TabsContent>
    </Tabs>
  );
}

const strip = () => screen.getByRole('tablist', { name: 'สถานะ' }).parentElement!;

function measure({ stripWidth }: { stripWidth: number }) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function offsetLeft(this: HTMLElement) {
    return NAMES.indexOf(this.textContent ?? '') * 150;
  });
  return vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(stripWidth);
}

describe('Tabs', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('brings the selected tab into the middle of a strip that is wider than the page', () => {
    measure({ stripWidth: 450 });
    const { rerender } = render(<Example value="ปิดแล้ว" />);
    expect(strip().scrollLeft).toBe(250);
    rerender(<Example value="รับทราบแล้ว" />);
    expect(strip().scrollLeft).toBe(100);
  });

  it('leaves a strip the user scrolled alone until its tabs or their width change', () => {
    const scrollWidth = measure({ stripWidth: 450 });
    const { rerender } = render(<Example value="ปิดแล้ว" />);
    strip().scrollLeft = 0;
    rerender(<Example value="ปิดแล้ว" />);
    expect(strip().scrollLeft).toBe(0);
    scrollWidth.mockReturnValue(480);
    rerender(<Example value="ปิดแล้ว" />);
    expect(strip().scrollLeft).toBe(250);
  });

  it('does not scroll when no tab is selected', () => {
    measure({ stripWidth: 450 });
    render(<Example value="ไม่มีแท็บนี้" />);
    expect(strip().scrollLeft).toBe(0);
  });

  it.each([
    ['segmented', 'data-[state=active]:bg-card'],
    ['underline', 'after:h-0.5'],
    ['rail', 'data-[state=active]:bg-accent'],
  ] as const)('marks the selected tab of the %s style', (variant, className) => {
    render(<Example variant={variant} />);
    expect(screen.getByRole('tab', { name: 'ใหม่' })).toHaveClass(className, 'min-h-11');
    expect(screen.getByRole('tab', { name: 'ใหม่' })).toHaveAttribute('aria-selected', 'true');
  });

  it('wraps on phones only when asked', () => {
    const { rerender } = render(<Example />);
    expect(screen.getByRole('tablist')).not.toHaveClass('max-sm:grid');
    rerender(<Example wrap />);
    expect(screen.getByRole('tablist')).toHaveClass('max-sm:grid', 'max-sm:grid-cols-6');
  });

  it('gives a count its tone', () => {
    render(<><TabCount>4</TabCount><TabCount tone="warning">2</TabCount><TabCount tone="attention">9</TabCount></>);
    expect(screen.getByText('4')).toHaveClass('text-muted-foreground');
    expect(screen.getByText('2')).toHaveClass('bg-warning-soft', 'text-warning-foreground');
    expect(screen.getByText('9')).toHaveClass('bg-destructive', 'text-destructive-foreground');
  });

  it('moves between tabs from the keyboard', async () => {
    render(
      <Tabs defaultValue="ใหม่">
        <TabsList aria-label="สถานะ">{NAMES.map((name) => <TabsTrigger key={name} value={name}>{name}</TabsTrigger>)}</TabsList>
      </Tabs>,
    );
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('tab', { name: 'ใหม่' })).toHaveFocus();
    await user.keyboard('{End}');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'ปิดแล้ว' })).toHaveAttribute('aria-selected', 'true'));
  });
});
