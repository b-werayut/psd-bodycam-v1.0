import { useEffect } from 'react';
import { Marker, Tooltip, useMap } from 'react-leaflet';

import { cameraMarkerIcon } from '@/components/map/cameraMarkerIcon';
import { MapCanvas } from '@/components/map/MapCanvas';
import type { DeviceDisplayState } from '@/components/status/deviceStateTone';

function FollowCamera({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    const point: [number, number] = [lat, lng];
    if (!map.getBounds().pad(-0.15).contains(point)) map.panTo(point, { animate: false });
  }, [lat, lng, map]);
  return null;
}

export default function CameraPositionMap({ lat, lng, stale, state, label }: {
  lat: number;
  lng: number;
  stale: boolean;
  state: DeviceDisplayState;
  label: string;
}) {
  return (
    <MapCanvas center={[lat, lng]} zoom={15} className="absolute inset-0 min-h-0">
      <FollowCamera lat={lat} lng={lng} />
      <Marker position={[lat, lng]} icon={cameraMarkerIcon({ state, stale })} title={label}>
        <Tooltip>{label}</Tooltip>
      </Marker>
    </MapCanvas>
  );
}
