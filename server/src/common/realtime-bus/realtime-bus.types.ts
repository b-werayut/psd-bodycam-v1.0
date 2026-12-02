export interface BroadcastTarget {
  emit(event: string, ...args: unknown[]): void;
  to(room: string): BroadcastTarget;
  disconnectSockets?(close?: boolean): void;
  socketsJoin?(room: string | string[]): void;
  socketsLeave?(room: string | string[]): void;
}

export interface BroadcastBus {
  to(room: string): BroadcastTarget;
  in?(room: string): BroadcastTarget;
}

export const REALTIME_REDIS_KEY = 'socket.io';

export const REALTIME_NAMESPACE = '/realtime';
