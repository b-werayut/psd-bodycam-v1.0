import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SearchInput } from './search-input';

describe('SearchInput', () => {
  it('is a search field with a decorative icon, whatever width its wrapper gets', () => {
    const onChange = vi.fn();
    const ref = createRef<HTMLInputElement>();
    render(<SearchInput ref={ref} aria-label="ค้นหากล้อง" wrapperClassName="w-64" className="bg-muted" value="" onChange={onChange} />);
    const field = screen.getByRole('searchbox', { name: 'ค้นหากล้อง' });
    expect(ref.current).toBe(field);
    expect(field).toHaveClass('pl-9', 'bg-muted');
    expect(field.parentElement).toHaveClass('w-64');
    expect(field.previousElementSibling).toHaveAttribute('aria-hidden', 'true');
    fireEvent.change(field, { target: { value: '1000027' } });
    expect(onChange).toHaveBeenCalledOnce();
  });
});
