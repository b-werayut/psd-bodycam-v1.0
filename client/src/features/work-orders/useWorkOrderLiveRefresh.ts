import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { useRealtime } from '@/providers/RealtimeProvider';

const DEBOUNCE_MS = 800;
export const CAMERA_STATUS_FALLBACK_MS = 60_000;

type WorkOrderChangedPayload = { workOrderId?: unknown };

export function useWorkOrderLiveRefresh(workOrderId?: string): void {
  const { connected, subscribe } = useRealtime();
  const queryClient = useQueryClient();
  const wasConnected = useRef(connected);

  useEffect(() => {
    if (connected && !wasConnected.current) {
      void queryClient.invalidateQueries({
        queryKey: workOrderId === undefined ? ['work-orders', 'list'] : ['work-orders', 'cameras', workOrderId],
      });
    }
    wasConnected.current = connected;
  }, [connected, queryClient, workOrderId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cameraTimer: ReturnType<typeof setTimeout> | undefined;
    const offCameras = subscribe('workorder:camera-status-changed', () => {
      if (cameraTimer) return;
      cameraTimer = setTimeout(() => {
        cameraTimer = undefined;
        void queryClient.invalidateQueries({
          queryKey: workOrderId === undefined ? ['work-orders', 'list'] : ['work-orders', 'cameras', workOrderId],
        });
      }, DEBOUNCE_MS);
    });
    const off = subscribe<WorkOrderChangedPayload | null | undefined>('workorder:changed', (payload) => {
      if (workOrderId !== undefined && payload?.workOrderId !== workOrderId) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (workOrderId === undefined) {
          void queryClient.invalidateQueries({ queryKey: ['work-orders', 'list'] });
          return;
        }
        void queryClient.invalidateQueries({ queryKey: ['work-orders', 'detail', workOrderId] });
        void queryClient.invalidateQueries({ queryKey: ['work-orders', 'events', workOrderId] });
      }, DEBOUNCE_MS);
    });
    return () => {
      off();
      offCameras();
      clearTimeout(timer);
      clearTimeout(cameraTimer);
    };
  }, [subscribe, queryClient, workOrderId]);
}
