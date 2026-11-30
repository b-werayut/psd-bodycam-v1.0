import { useQuery } from '@tanstack/react-query';

import { CAMERA_STATUS_FALLBACK_MS, useWorkOrderLiveRefresh } from './useWorkOrderLiveRefresh';
import { workOrdersApi } from './workOrders.api';

export function useWorkOrderDetail(id: string) {
  useWorkOrderLiveRefresh(id);
  const detail = useQuery({
    queryKey: ['work-orders', 'detail', id],
    queryFn: () => workOrdersApi.detail(id),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const cameras = useQuery({
    queryKey: ['work-orders', 'cameras', id],
    queryFn: () => workOrdersApi.cameras(id),
    enabled: Boolean(detail.data?.cameras.length),
    refetchInterval: CAMERA_STATUS_FALLBACK_MS,
  });
  if (!detail.data || !cameras.data || cameras.dataUpdatedAt < detail.dataUpdatedAt) return detail;

  const currentByRef = new Map(cameras.data.map((camera) => [camera.deviceRef, camera]));
  return {
    ...detail,
    data: {
      ...detail.data,
      cameras: detail.data.cameras.map((camera) => currentByRef.get(camera.deviceRef) ?? camera),
    },
  };
}
