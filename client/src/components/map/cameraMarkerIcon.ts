import { divIcon, type DivIcon } from 'leaflet';

import bodycamOffline from '@/assets/markers/bodycam-offline.png';
import bodycamOnline from '@/assets/markers/bodycam-online.png';
import type { DeviceDisplayState } from '@/components/status/deviceStateTone';

const icons = new Map<string, DivIcon>();

export function cameraMarkerIcon({ state, stale, selected = false }: {
  state: DeviceDisplayState;
  stale: boolean;
  selected?: boolean;
}): DivIcon {
  const key = `${state}|${stale}|${selected}`;
  const cached = icons.get(key);
  if (cached) return cached;

  const attributes = `data-state="${state}"${stale ? ' data-stale' : ''}${selected ? ' data-selected' : ''}`;
  const pin = state === 'online' ? bodycamOnline : bodycamOffline;
  const icon = divIcon({
    className: 'tracking-marker-icon',
    html: `<span class="tracking-marker" ${attributes}><img class="tracking-marker__pin" src="${pin}" alt="" /></span>`,
    iconSize: [40, 48],
    iconAnchor: [20, 46],
    tooltipAnchor: [0, -36],
  });
  icons.set(key, icon);
  return icon;
}
