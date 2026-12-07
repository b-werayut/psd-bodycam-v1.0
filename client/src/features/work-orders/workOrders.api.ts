import { api } from '@/lib/apiClient';
import {
  workOrderCamerasSchema,
  workOrderDetailSchema,
  workOrderEventsSchema,
  workOrderListSchema,
  type WorkOrderStatus,
} from './workOrders.contract';

export { workOrderStatusSchema } from './workOrders.contract';
export type {
  BookingFull,
  BookingSummary,
  WorkOrderCamera,
  WorkOrderDetail,
  WorkOrderEvent,
  WorkOrderRow,
  WorkOrderStatus,
} from './workOrders.contract';

export type WorkOrderListParams = {
  deviceId?: string;
  status?: WorkOrderStatus;
  q?: string;
  page: number;
  pageSize: number;
};

export const workOrdersApi = {
  list: (params: WorkOrderListParams) =>
    api
      .get<unknown>('/work-orders', {
        params: {
          ...(params.deviceId ? { deviceId: params.deviceId } : {}),
          ...(params.status ? { status: params.status } : {}),
          ...(params.q ? { q: params.q } : {}),
          page: params.page,
          pageSize: params.pageSize,
        },
      })
      .then(({ data }) => workOrderListSchema.parse(data)),
  detail: (id: string) =>
    api.get<unknown>(`/work-orders/${id}`).then(({ data }) => workOrderDetailSchema.parse(data)),
  cameras: (id: string) =>
    api.get<unknown>(`/work-orders/${id}/cameras`).then(({ data }) => workOrderCamerasSchema.parse(data).data),
  events: (id: string) =>
    api.get<unknown>(`/work-orders/${id}/events`).then(({ data }) => workOrderEventsSchema.parse(data).data),
};
