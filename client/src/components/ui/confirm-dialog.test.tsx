import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { useConfirm, type ConfirmRequest } from './confirm-dialog';

let askFromHarness: (request: ConfirmRequest) => void = () => {};

function Harness({ request }: { request: ConfirmRequest }) {
  const { ask, dialog } = useConfirm();
  askFromHarness = ask;
  return (
    <>
      <button type="button" onClick={() => ask(request)}>
        เปิด
      </button>
      {dialog}
    </>
  );
}

function renderHarness(request: ConfirmRequest) {
  render(
    <LanguageProvider>
      <Harness request={request} />
    </LanguageProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useConfirm', () => {
  it('confirms a destructive request with its own labels and returns focus to the opener', async () => {
    const onConfirm = vi.fn();
    renderHarness({
      title: 'ลบรายการ',
      description: 'ลบแล้วกู้คืนไม่ได้',
      confirmLabel: 'ลบ',
      cancelLabel: 'ไม่ลบ',
      tone: 'destructive',
      onConfirm,
    });

    await userEvent.click(screen.getByRole('button', { name: 'เปิด' }));
    const dialog = await screen.findByRole('dialog', { name: 'ลบรายการ' });
    expect(dialog).toHaveTextContent('ลบแล้วกู้คืนไม่ได้');
    expect(screen.getByRole('button', { name: 'ไม่ลบ' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'ลบ' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'เปิด' })).toHaveFocus();
  });

  it('uses the default cancel label and closes on Escape without confirming', async () => {
    const onConfirm = vi.fn();
    renderHarness({ title: 'ยืนยันการทำรายการ', confirmLabel: 'ตกลง', onConfirm });

    await userEvent.click(screen.getByRole('button', { name: 'เปิด' }));
    const dialog = await screen.findByRole('dialog', { name: 'ยืนยันการทำรายการ' });
    expect(dialog.querySelector('p')).toBeNull();
    expect(screen.getByRole('button', { name: 'ยกเลิก' })).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes without moving focus when nothing was focused before asking', async () => {
    renderHarness({ title: 'ไม่มีโฟกัสเดิม', confirmLabel: 'ตกลง', onConfirm: vi.fn() });
    vi.spyOn(Document.prototype, 'activeElement', 'get').mockReturnValueOnce(null);

    act(() => askFromHarness({ title: 'ไม่มีโฟกัสเดิม', confirmLabel: 'ตกลง', onConfirm: vi.fn() }));
    await screen.findByRole('dialog', { name: 'ไม่มีโฟกัสเดิม' });
    await userEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'เปิด' })).not.toHaveFocus();
  });
});
