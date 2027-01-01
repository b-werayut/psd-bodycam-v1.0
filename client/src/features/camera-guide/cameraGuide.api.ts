import { AxiosError } from 'axios';

import { api, REQUEST_TIMEOUT_MS } from '@/lib/apiClient';

export const CAMERA_GUIDE_PATH = '/nwl-mpt230/';

const unreachable = (cause: unknown): never => {
  throw AxiosError.from(cause, AxiosError.ERR_NETWORK);
};

export const cameraGuideApi = {
  open: async (): Promise<string> => {
    await api.post('/camera-guide/session');
    const guide = await fetch(CAMERA_GUIDE_PATH, { method: 'HEAD', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }).catch(unreachable);
    if (!guide.ok || guide.redirected) throw new Error(`camera guide did not open: ${guide.status} ${guide.url}`);
    return CAMERA_GUIDE_PATH;
  },
};
