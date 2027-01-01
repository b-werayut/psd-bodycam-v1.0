import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Switch } from './switch';

describe('Switch', () => {
  it.each([[false, true], [true, false]])('asks to go from %s to %s when pressed or toggled with Space', async (checked, next) => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch checked={checked} onCheckedChange={onCheckedChange} aria-label="เข้าสู่ระบบด้วย Microsoft" />);
    const control = screen.getByRole('switch', { name: 'เข้าสู่ระบบด้วย Microsoft' });
    expect(control).toHaveAttribute('aria-checked', String(checked));
    await user.click(control);
    await user.keyboard(' ');
    expect(onCheckedChange.mock.calls).toEqual([[next], [next]]);
  });

  it('does nothing while disabled and passes its element to the ref', async () => {
    const onCheckedChange = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(<Switch ref={ref} checked={false} disabled onCheckedChange={onCheckedChange} aria-label="เปิดใช้" />);
    await userEvent.click(screen.getByRole('switch', { name: 'เปิดใช้' }));
    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(ref.current).toBe(screen.getByRole('switch', { name: 'เปิดใช้' }));
  });
});
