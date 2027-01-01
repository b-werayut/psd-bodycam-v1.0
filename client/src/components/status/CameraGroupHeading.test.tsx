import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { CameraGroupHeading } from './CameraGroupHeading';

describe('CameraGroupHeading', () => {
  it('is a small label, as small as its count', () => {
    render(<LanguageProvider><CameraGroupHeading count={3} /></LanguageProvider>);
    expect(screen.getByRole('heading', { level: 2, name: 'กล้องในระบบ' })).toHaveClass('text-caption', 'font-semibold');
    expect(screen.getByText('3 รายการ')).toHaveClass('text-caption');
  });
});
