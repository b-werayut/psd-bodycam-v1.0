import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { CameraGroupHeading } from './CameraGroupHeading';

describe('CameraGroupHeading', () => {
  it('is never smaller than the camera names under it', () => {
    render(<LanguageProvider><CameraGroupHeading count={3} /></LanguageProvider>);
    expect(screen.getByRole('heading', { level: 2, name: 'กล้องในระบบ' })).toHaveClass('text-control', 'font-semibold');
    expect(screen.getByText('3 รายการ')).toHaveClass('text-caption');
  });
});
