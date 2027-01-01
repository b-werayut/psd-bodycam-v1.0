import { icon } from 'leaflet';
import { Marker, Tooltip } from 'react-leaflet';

import workSitePin from '@/assets/markers/work-site.svg';
import { MapCanvas } from '@/components/map/MapCanvas';
import { cn } from '@/lib/utils';

const SITE_ICON = icon({
  iconUrl: workSitePin, className: 'work-site-marker', iconSize: [30, 40], iconAnchor: [15, 39], tooltipAnchor: [15, -24],
});

export function WorkOrderSiteMap({ point, name, className = 'h-72 sm:h-80' }: { point: [number, number]; name: string; className?: string }) {
  return <MapCanvas center={point} zoom={15} className={cn('min-h-0', className)}>
    <Marker position={point} icon={SITE_ICON} title={name} alt={name}>
      <Tooltip>{name}</Tooltip>
    </Marker>
  </MapCanvas>;
}
