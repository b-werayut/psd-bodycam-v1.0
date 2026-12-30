import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { talkApi } from './talk.api';
import { useTalkOccupancy } from './useTalkOccupancy';

vi.mock('@/providers/RealtimeProvider', () => {
  const realtime = { connected: true, subscribe: () => () => undefined };
  return { useRealtime: () => realtime };
});

it('asks who is talking again when the live cameras change, not when only their order does', async () => {
  const occupancy = vi.spyOn(talkApi, 'occupancy').mockResolvedValue([]);
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <LanguageProvider>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </LanguageProvider>
  );
  const { rerender } = renderHook(({ codes }) => useTalkOccupancy(codes), {
    wrapper,
    initialProps: { codes: ['CAM-2', 'CAM-1'] },
  });
  await waitFor(() => expect(occupancy).toHaveBeenCalledTimes(1));

  rerender({ codes: ['CAM-1', 'CAM-2'] });
  expect(occupancy).toHaveBeenCalledTimes(1);

  rerender({ codes: ['CAM-1', 'CAM-2', 'CAM-3'] });
  await waitFor(() => expect(occupancy).toHaveBeenCalledTimes(2));
});
