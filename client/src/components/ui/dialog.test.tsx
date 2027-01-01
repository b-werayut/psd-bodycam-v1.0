import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { actionToast } from './action-toast';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle, focusDialogPanel, type DialogContentProps } from './dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu';
import { Toaster } from './sonner';

function FormInDialog({ onInteractOutside }: Pick<DialogContentProps, 'onInteractOutside'>) {
  const [open, setOpen] = useState(true);
  return (
    <LanguageProvider>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel="ปิดฟอร์ม" onInteractOutside={onInteractOutside}>
          <DialogTitle>ฟอร์มทดสอบ</DialogTitle>
          <DialogDescription>กรอกข้อมูล</DialogDescription>
          <input aria-label="ชื่อ" />
        </DialogContent>
      </Dialog>
      <Toaster />
    </LanguageProvider>
  );
}

const untilOutsideClicksAreWatched = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const backdrop = () => document.querySelector('.z-drawer-backdrop')!;

async function closeToast(title: string) {
  act(() => { actionToast.warning(title, 'รายละเอียด'); });
  const close = await screen.findByRole('button', { name: `${translate('th', 'common.close')}: ${title}`, hidden: true });
  await userEvent.setup({ pointerEventsCheck: 0 }).click(close);
  await waitFor(() => expect(screen.queryByText(title)).not.toBeInTheDocument());
}

describe('DialogContent', () => {
  it('stays open with the typed text when a notification above it is closed', async () => {
    render(<FormInDialog />);
    await untilOutsideClicksAreWatched();
    fireEvent.change(screen.getByLabelText('ชื่อ'), { target: { value: 'สมชาย' } });
    await closeToast('มีคำขอใหม่');
    expect(screen.getByRole('dialog', { name: 'ฟอร์มทดสอบ' })).toBeInTheDocument();
    expect(screen.getByLabelText('ชื่อ')).toHaveValue('สมชาย');
  });

  it('still closes when the backdrop is pressed', async () => {
    render(<FormInDialog />);
    await untilOutsideClicksAreWatched();
    await userEvent.setup({ pointerEventsCheck: 0 }).click(backdrop());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('hands other outside presses to its own handler, never the notification ones', async () => {
    const onInteractOutside = vi.fn((event: Event) => event.preventDefault());
    render(<FormInDialog onInteractOutside={onInteractOutside} />);
    await untilOutsideClicksAreWatched();
    await closeToast('อีกข้อความ');
    expect(onInteractOutside).not.toHaveBeenCalled();
    await userEvent.setup({ pointerEventsCheck: 0 }).click(backdrop());
    expect(onInteractOutside).toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

function Page({ keepOpener = true, ...content }: { keepOpener?: boolean } & Partial<DialogContentProps>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && !keepOpener ? null : <button type="button" onClick={() => setOpen(true)}>เปิดฟอร์ม</button>}
      <DropdownMenu>
        <DropdownMenuTrigger>เครื่องมือ</DropdownMenuTrigger>
        <DropdownMenuContent><DropdownMenuItem onSelect={() => setOpen(true)}>เปิดจากเมนู</DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>
      <button type="button">ปุ่มอื่น</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel="ปิดฟอร์ม" {...content}>
          <DialogTitle>ฟอร์มทดสอบ</DialogTitle>
          <DialogDescription>กรอกข้อมูล</DialogDescription>
          <DialogBody><input aria-label="ชื่อ" /></DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}

const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('DialogContent focus', () => {
  it('returns to the button that opened it although that button is not a dialog trigger', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'เปิดฟอร์ม' }));
    expect(screen.getByLabelText('ชื่อ')).toHaveFocus();
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByRole('button', { name: 'เปิดฟอร์ม' })).toHaveFocus();
  });

  it('returns to the menu button when it was opened from a menu item', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'เครื่องมือ' }));
    await user.click(await screen.findByRole('menuitem', { name: 'เปิดจากเมนู' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByRole('button', { name: 'เครื่องมือ' })).toHaveFocus();
  });

  it('lets a dialog choose another place to return to', async () => {
    const user = userEvent.setup();
    render(<Page onCloseAutoFocus={(event) => {
      event.preventDefault();
      screen.getByRole('button', { name: 'ปุ่มอื่น' }).focus();
    }} />);
    await user.click(screen.getByRole('button', { name: 'เปิดฟอร์ม' }));
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByRole('button', { name: 'ปุ่มอื่น' })).toHaveFocus();
  });

  it('does not chase an opener that has left the page', async () => {
    const user = userEvent.setup();
    render(<Page keepOpener={false} />);
    await user.click(screen.getByRole('button', { name: 'เปิดฟอร์ม' }));
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByRole('button', { name: 'เปิดฟอร์ม' })).not.toHaveFocus();
  });

  it('can start on the panel itself instead of its first field', async () => {
    const user = userEvent.setup();
    render(<Page onOpenAutoFocus={focusDialogPanel} />);
    await user.click(screen.getByRole('button', { name: 'เปิดฟอร์ม' }));
    expect(screen.getByRole('dialog')).toHaveFocus();
    const detached = new Event('focus', { cancelable: true });
    focusDialogPanel(detached);
    expect(detached.defaultPrevented).toBe(true);
  });

  it('scrolls its body and keeps the frame still', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'เปิดฟอร์ม' }));
    expect(screen.getByRole('dialog')).toHaveClass('overflow-x-hidden', 'overflow-y-hidden');
    expect(screen.getByLabelText('ชื่อ').closest('[data-slot="dialog-body"]')).toHaveClass('min-h-0', 'overflow-y-auto');
  });
});
