import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Dialog, DialogContent, DialogTitle } from './dialog';
import { SearchSelect } from './search-select';

function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="pick">บริษัทที่จะผูก</label>
      <SearchSelect
        id="pick"
        value={value}
        onChange={setValue}
        options={[
          { value: '1', label: 'บริษัทบัญชี (ACC)' },
          { value: '2', label: 'บริษัทสร้างบ้าน (HOUSE)' },
          { value: '3', label: 'ปิดไว้', disabled: true },
        ]}
        emptyText="ไม่พบรายการ"
        clearLabel="ล้างค่า"
      />
      <button type="button">ปุ่มข้างนอก</button>
      <output data-testid="picked">{value}</output>
    </>
  );
}

describe('SearchSelect', () => {
  it('ให้ปุ่มล้างค่าและตัวเลือกมีพื้นที่แตะอย่างน้อย 44px บนอุปกรณ์สัมผัส', async () => {
    render(<Harness initial="1" />);

    expect(screen.getByRole('button', { name: 'ล้างค่า' })).toHaveClass(
      'size-11',
      '[@media(pointer:fine)]:size-8',
    );

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));

    for (const option of screen.getAllByRole('option')) {
      expect(option).toHaveClass('min-h-11', '[@media(pointer:fine)]:min-h-9');
    }
  });

  it('คลิกเลือกแล้วปิดรายการและโชว์ป้ายทันที ไม่ต้องไปคลิกที่อื่นก่อน', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    await userEvent.click(await screen.findByRole('option', { name: /บริษัทบัญชี/ }));

    expect(screen.getByTestId('picked')).toHaveTextContent('1');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByLabelText('บริษัทที่จะผูก')).toHaveValue('บริษัทบัญชี (ACC)');
  });

  it('เลือกด้วยลูกศรขึ้น/ลงและ Enter แล้วปิดรายการ', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Enter}');

    expect(screen.getByTestId('picked')).toHaveTextContent('1');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('คลิกช่องเดิมหลังเลือกแล้วเปิดรายการอีกครั้งแม้ยังมีโฟกัส', async () => {
    render(<Harness />);
    const picker = screen.getByRole('combobox', { name: 'บริษัทที่จะผูก' });
    await userEvent.click(picker);
    await userEvent.click(screen.getByRole('option', { name: /บริษัทบัญชี/ }));
    expect(picker).toHaveFocus();
    expect(screen.queryByRole('listbox')).toBeNull();
    await userEvent.click(picker);
    expect(screen.getByRole('option', { name: /บริษัทสร้างบ้าน/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /บริษัทสร้างบ้าน/ }));
    expect(screen.getByTestId('picked')).toHaveTextContent('2');
  });

  it('วางคำค้นแล้วกรองรายการ และ Escape ปิดโดยไม่เปลี่ยนค่า', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const combobox = screen.getByLabelText('บริษัทที่จะผูก');
    await user.click(combobox);
    await user.paste('สร้างบ้าน');

    expect(screen.getByRole('option', { name: /บริษัทสร้างบ้าน/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /บริษัทบัญชี/ })).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('picked')).toHaveTextContent('');
  });

  it('ล้างค่าที่เลือกแล้วคืนโฟกัสให้ combobox', async () => {
    render(<Harness initial="1" />);

    await userEvent.click(screen.getByRole('button', { name: 'ล้างค่า' }));

    expect(screen.getByTestId('picked')).toHaveTextContent('');
    expect(screen.getByLabelText('บริษัทที่จะผูก')).toHaveFocus();
  });

  it('คลิก option ที่ปิดไว้ไม่เปลี่ยนค่าและรายการยังเปิดอยู่', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    await userEvent.click(await screen.findByRole('option', { name: 'ปิดไว้' }));

    expect(screen.getByTestId('picked')).toHaveTextContent('');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('คลิกที่อื่นปิดรายการโดยไม่เปลี่ยนค่า', async () => {
    render(<Harness initial="1" />);

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'ปุ่มข้างนอก' }));

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('picked')).toHaveTextContent('1');
  });

  it.each(['ACC', 'ไม่มีทางเจอ'])('คงคำค้น %s เมื่อคลิกออกและกลับเข้ามาใหม่', async (query) => {
    const user = userEvent.setup();
    render(<Harness />);
    const picker = screen.getByLabelText('บริษัทที่จะผูก');

    await user.type(picker, query);
    await user.click(screen.getByRole('button', { name: 'ปุ่มข้างนอก' }));

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(picker).toHaveValue(query);
    expect(screen.getByTestId('picked')).toHaveTextContent('');

    await user.click(picker);
    expect(picker).toHaveValue(query);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(picker).toHaveValue('');
  });

  it('คงคำค้นหลังคลิกออกจนกว่าจะเลือกรายการหรือล้างค่า', async () => {
    const user = userEvent.setup();
    render(<Harness initial="1" />);
    const picker = screen.getByLabelText('บริษัทที่จะผูก');
    await user.type(picker, 'HOUSE');
    await user.click(screen.getByRole('button', { name: 'ปุ่มข้างนอก' }));
    expect(picker).toHaveValue('HOUSE');
    expect(screen.getByTestId('picked')).toHaveTextContent('1');

    await user.click(picker);
    await user.click(screen.getByRole('option', { name: /บริษัทสร้างบ้าน/ }));
    expect(picker).toHaveValue('บริษัทสร้างบ้าน (HOUSE)');
    await user.type(picker, 'ACC');
    await user.click(screen.getByRole('button', { name: 'ล้างค่า' }));
    expect(picker).toHaveValue('');
    expect(screen.getByTestId('picked')).toHaveTextContent('');
  });
});

describe('SearchSelect — รายการหนีกรอบที่ overflow-hidden', () => {
  it('รายการ portal ไปที่ document.body ไม่อยู่ในกล่องที่ครอบช่อง', async () => {
    render(
      <div data-testid="clipping-card" style={{ overflow: 'hidden' }}>
        <Harness />
      </div>,
    );

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    const list = screen.getByRole('listbox');
    const options = screen.getAllByRole('option');

    expect(list.parentElement).toBe(document.body);
    expect(screen.getByTestId('clipping-card')).not.toContainElement(list);
    expect(list).toHaveClass('fixed', 'overflow-y-auto');
    expect(screen.getByLabelText('บริษัทที่จะผูก')).toHaveClass(
      'text-control',
      '[@media(pointer:coarse)]:text-field',
    );
    for (const option of options) {
      expect(option).toHaveClass('text-control');
      expect(option).not.toHaveClass('text-sm');
    }
  });

  it('ปลด pointer-events ของตัวเองไว้ (ใช้ในกล่อง dialog ได้)', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));

    expect(screen.getByRole('listbox')).toHaveStyle({ pointerEvents: 'auto' });
  });
});

describe('SearchSelect — ใช้ใน Dialog', () => {
  it('ไม่ยกเลิก wheel ของรายการที่ portal ออกนอก Dialog', async () => {
    render(
      <Dialog open>
        <DialogContent closeLabel="ปิด">
          <DialogTitle>แก้ไขพนักงาน</DialogTitle>
          <Harness />
        </DialogContent>
      </Dialog>,
    );

    expect(screen.getByRole('button', { name: 'ปิด' })).toHaveClass('size-11');

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    const list = screen.getByRole('listbox');
    const wheel = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaY: 120,
    });

    fireEvent(list, wheel);

    expect(wheel.defaultPrevented).toBe(false);
  });
});

describe('SearchSelect — keyboard and placement edges', () => {
  it('closes when focus moves on with Tab, so the open list never covers the next control', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    expect(screen.getByLabelText('บริษัทที่จะผูก')).toHaveFocus();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getAllByRole('option').every((option) => option.tabIndex === -1)).toBe(true);
    await user.tab();
    expect(screen.getByRole('button', { name: 'ปุ่มข้างนอก' })).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('stays open while focus only moves to its own clear button', async () => {
    const user = userEvent.setup();
    render(<Harness initial="1" />);
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'ล้างค่า' })).toHaveFocus();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('keeps focus in the field while the list is pressed or dragged', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    expect(fireEvent.mouseDown(screen.getByRole('listbox'))).toBe(false);
    expect(screen.getByLabelText('บริษัทที่จะผูก')).toHaveFocus();
  });

  it('scrolls the option reached with the arrow keys into view', async () => {
    const scrolled: Array<string | null> = [];
    const scrollIntoView = vi.fn(function scrollIntoView(this: Element) { scrolled.push(this.textContent); });
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollIntoView });
    try {
      render(<Harness />);
      await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
      await userEvent.keyboard('{ArrowDown}{ArrowDown}');
      const labels = screen.getAllByRole('option').map((option) => option.textContent);
      expect(scrolled).toEqual([labels[0], labels[1]]);
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' });
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('shows the full label of a cut option on hover', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    const label = screen.getByText('ปิดไว้');
    expect(label).toHaveClass('truncate');
    expect(label).toHaveAttribute('title', 'ปิดไว้');
  });

  it('drops the saved search when the selected value changes externally', async () => {
    const user = userEvent.setup();
    const props = {
      id: 'external', ariaLabel: 'กล้อง', onChange: vi.fn(),
      options: [{ value: '1', label: 'Camera 1' }, { value: '2', label: 'Camera 2' }],
      emptyText: 'ไม่พบรายการ', clearLabel: 'ล้างค่า',
    };
    const { rerender } = render(<SearchSelect {...props} value="1" />);
    const picker = screen.getByRole('combobox', { name: 'กล้อง' });
    await user.type(picker, 'saved search');
    await user.click(document.body);
    expect(picker).toHaveValue('saved search');

    rerender(<SearchSelect {...props} value="2" />);
    expect(picker).toHaveValue('Camera 2');
  });

  it('opens with the arrow key after Escape and ignores Escape and Enter that have nothing to act on', async () => {
    render(<Harness />);
    const combobox = screen.getByLabelText('บริษัทที่จะผูก');

    await userEvent.click(combobox);
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByTestId('picked')).toHaveTextContent('');

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(combobox).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[0].id);
  });

  it('does not commit a disabled option that became active under the pointer', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByLabelText('บริษัทที่จะผูก'));
    const disabled = screen.getByRole('option', { name: 'ปิดไว้' });
    fireEvent.mouseEnter(disabled);
    await userEvent.keyboard('{Enter}');

    expect(screen.getByTestId('picked')).toHaveTextContent('');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(disabled.parentElement).not.toHaveClass('text-accent-foreground');
  });

  it('skips a disabled option that moved under the active index when the options change', async () => {
    const onChange = vi.fn();
    const enabled = [
      { value: '1', label: 'หนึ่ง' },
      { value: '2', label: 'สอง' },
    ];
    const { rerender } = render(
      <SearchSelect id="swap" ariaLabel="สลับ" value="" onChange={onChange} options={enabled} emptyText="ไม่พบ" clearLabel="ล้าง" />,
    );
    await userEvent.click(screen.getByLabelText('สลับ'));
    await userEvent.keyboard('{ArrowDown}');

    rerender(
      <SearchSelect
        id="swap"
        ariaLabel="สลับ"
        value=""
        onChange={onChange}
        options={[{ value: '1', label: 'หนึ่ง', disabled: true }, enabled[1]]}
        emptyText="ไม่พบ"
        clearLabel="ล้าง"
      />,
    );
    await userEvent.keyboard('{Enter}');

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('lets ordinary typing filter without treating it as a command', async () => {
    render(<Harness />);
    await userEvent.type(screen.getByLabelText('บริษัทที่จะผูก'), 'ACC');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByTestId('picked')).toHaveTextContent('');
  });

  it('shows the empty text when nothing matches', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByLabelText('บริษัทที่จะผูก'));
    await user.paste('ไม่มีทางเจอ');

    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByRole('listbox')).toHaveTextContent('ไม่พบรายการ');
  });

  it('opens upward near the bottom of the window and wraps long labels', async () => {
    render(
      <SearchSelect
        id="up"
        ariaLabel="ล่างสุด"
        value=""
        onChange={() => {}}
        options={[{ value: '1', label: 'ชื่อยาวมาก' }]}
        emptyText="ไม่พบรายการ"
        clearLabel="ล้างค่า"
        wrapOptions
      />,
    );
    const combobox = screen.getByLabelText('ล่างสุด');
    combobox.getBoundingClientRect = () =>
      ({ top: window.innerHeight - 50, bottom: window.innerHeight - 10, left: 10, width: 200 }) as DOMRect;

    await userEvent.click(combobox);

    const list = screen.getByRole('listbox');
    expect(list).toHaveClass('-mt-1');
    expect(list.style.transform).toBe('translateY(-100%)');
    expect(screen.getByText('ชื่อยาวมาก')).toHaveClass('whitespace-normal');
  });
});
