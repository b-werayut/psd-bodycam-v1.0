import { useEffect, useRef, useState, type ReactNode } from 'react';

import { LiveStreamDialog } from '@/features/streaming/components/LiveStreamDialog';
import type { LiveTarget } from '@/features/streaming/livePlayer';
import { deviceCodeSchema } from '@/lib/deviceIdentity';
import { WorkOrderLiveCameraLocation } from './WorkOrderLiveCameraLocation';
import type { WorkOrderCamera, WorkOrderRow } from './workOrders.api';

export type LiveWorkOrder = Pick<WorkOrderRow, 'workOrderNo' | 'title'>;
export type WatchWorkOrderCamera = (
  camera: WorkOrderCamera & { deviceCode: string },
  trigger: HTMLElement,
  workOrder: LiveWorkOrder,
) => void;

type Watching = LiveTarget & { deviceId: string | null; workOrder: LiveWorkOrder };

function LiveWorkOrderHeading({ workOrder }: { workOrder: LiveWorkOrder }) {
  return (
    <div data-slot="live-work-order" className="min-w-0 max-w-full border-l border-border pl-4 sm:max-w-[28rem]">
      <p className="work-order-id truncate text-control font-medium">{workOrder.workOrderNo}</p>
      <p className="truncate text-caption text-muted-foreground">{workOrder.title}</p>
    </div>
  );
}

export function useWorkOrderLiveWatch(): {
  onWatch: WatchWorkOrderCamera;
  liveDialog: ReactNode;
} {
  const [watching, setWatching] = useState<Watching | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const open = watching !== null;
  useEffect(() => {
    if (open) return undefined;
    const trigger = triggerRef.current;
    if (!trigger) return undefined;
    triggerRef.current = null;
    const timer = window.setTimeout(() => { if (trigger.isConnected) trigger.focus(); }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);
  const onWatch: WatchWorkOrderCamera = (camera, trigger, workOrder) => {
    const code = deviceCodeSchema.safeParse(camera.deviceCode);
    if (!code.success) return;
    triggerRef.current = trigger;
    setWatching({
      deviceId: camera.deviceId,
      deviceCode: code.data,
      deviceName: camera.name,
      workOrder: { workOrderNo: workOrder.workOrderNo, title: workOrder.title },
    });
  };
  const liveDialog = watching ? (
    <LiveStreamDialog
      device={watching}
      onClose={() => setWatching(null)}
      headerContext={<LiveWorkOrderHeading workOrder={watching.workOrder} />}
      locationPanel={<WorkOrderLiveCameraLocation deviceId={watching.deviceId} />}
    />
  ) : null;
  return { onWatch, liveDialog };
}
