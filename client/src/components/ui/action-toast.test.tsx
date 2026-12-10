import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/i18n/LanguageProvider';

import { Toaster } from './sonner';
import { actionToast } from './action-toast';

function renderToaster() {
  return render(<LanguageProvider><Toaster /></LanguageProvider>);
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('actionToast', () => {
  it('shows the success title and description', async () => {
    renderToaster();

    actionToast.success('จำแนกบริษัทแล้ว', 'ผูกกับรถต่อได้เลย');

    const title = (await screen.findAllByText('จำแนกบริษัทแล้ว'))[0];
    expect(title).toBeInTheDocument();
    expect(screen.getAllByText('ผูกกับรถต่อได้เลย').length).toBeGreaterThan(0);
  });

  it('shows the error title and recovery details', async () => {
    renderToaster();

    actionToast.error('ผูกอุปกรณ์ไม่สำเร็จ', 'อุปกรณ์นี้ยังไม่ได้จำแนกบริษัท');

    const title = (await screen.findAllByText('ผูกอุปกรณ์ไม่สำเร็จ'))[0];
    expect(title).toBeInTheDocument();
    expect(screen.getAllByText('อุปกรณ์นี้ยังไม่ได้จำแนกบริษัท').length).toBeGreaterThan(0);
  });

  it('ไม่มีคำอธิบาย = แสดงแค่หัวเรื่อง ไม่มีบรรทัดว่าง', async () => {
    renderToaster();

    actionToast.success('ปลดการผูกแล้ว');

    const title = (await screen.findAllByText('ปลดการผูกแล้ว'))[0];
    expect(title.parentElement?.querySelectorAll('p')).toHaveLength(1);
  });

  it('alert = warning tone with an action button that runs its handler', async () => {
    renderToaster();
    const onClick = vi.fn();

    actionToast.alert('กล้อง SIM-0007 หาย', 'ตรวจที่ DSS', { label: 'ดู', onClick });

    const title = (await screen.findAllByText('กล้อง SIM-0007 หาย'))[0];
    expect(title).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'ดู' })[0]);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('warning = warning tone with no action button', async () => {
    renderToaster();

    actionToast.warning('มีรอบ sync ที่กำลังทำงานอยู่', 'ลองอีกครั้งในอีกสักครู่');

    const title = (await screen.findAllByText('มีรอบ sync ที่กำลังทำงานอยู่'))[0]!;
    expect(screen.getAllByText('ลองอีกครั้งในอีกสักครู่').length).toBeGreaterThan(0);
    const card = title.closest('.pointer-events-auto')!;
    expect(card.querySelector('.bg-warning')).not.toBeNull();
    expect(card.querySelectorAll('button')).toHaveLength(1);
  });

  it('dismisses only the toast whose close button was clicked', async () => {
    renderToaster();
    actionToast.success('คัดลอกพิกัดแล้ว');
    actionToast.error('บันทึกไม่สำเร็จ');

    await userEvent.click(await screen.findByRole('button', { name: 'ปิด: คัดลอกพิกัดแล้ว' }));

    await waitFor(() => expect(screen.queryByText('คัดลอกพิกัดแล้ว')).not.toBeInTheDocument());
    expect(screen.getByText('บันทึกไม่สำเร็จ')).toBeInTheDocument();
  });

  it('localizes the close button in English', async () => {
    window.localStorage.setItem('bodycam.language', 'en');
    renderToaster();
    actionToast.success('Coordinates copied');

    expect(await screen.findByRole('button', { name: 'Close: Coordinates copied' })).toBeInTheDocument();
  });
});
