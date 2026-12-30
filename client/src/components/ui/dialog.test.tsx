import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { actionToast } from './action-toast';
import { Dialog, DialogContent, DialogDescription, DialogTitle, type DialogContentProps } from './dialog';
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
