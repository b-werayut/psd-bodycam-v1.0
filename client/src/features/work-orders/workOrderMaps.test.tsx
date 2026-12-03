import { render } from '@testing-library/react';
import L from 'leaflet';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import CameraPositionMap from './CameraPositionMap';
import { WorkOrderSiteMap } from './WorkOrderSiteMap';

const withLanguage = (ui: ReactElement) => <LanguageProvider>{ui}</LanguageProvider>;

describe('work-order maps', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  });
  afterEach(() => vi.restoreAllMocks());

  it('marks the camera and pans only when it moves out of the inner view', () => {
    const panTo = vi.spyOn(L.Map.prototype, 'panTo');
    const camera = (lat: number, lng: number) => withLanguage(
      <CameraPositionMap lat={lat} lng={lng} stale={false} state="online" label="ตำแหน่งกล้อง SIM-0001" />,
    );
    const { container, rerender } = render(camera(13.75, 100.5));
    expect(container.querySelector('.leaflet-marker-icon[title="ตำแหน่งกล้อง SIM-0001"]')).not.toBeNull();
    expect(panTo).not.toHaveBeenCalled();
    rerender(camera(13.7501, 100.5001));
    expect(panTo).not.toHaveBeenCalled();
    rerender(camera(14.5, 101.5));
    expect(panTo).toHaveBeenCalledExactlyOnceWith([14.5, 101.5], { animate: false });
  });

  it('pins the work site with its name and a default height', () => {
    const { container } = render(withLanguage(<WorkOrderSiteMap point={[13.75, 100.5]} name="คลังลาดพร้าว" />));
    const marker = container.querySelector('.leaflet-marker-icon');
    expect(marker).toHaveAttribute('title', 'คลังลาดพร้าว');
    expect(marker).toHaveAttribute('alt', 'คลังลาดพร้าว');
    expect(container.querySelector('.h-72')).not.toBeNull();
  });
});
