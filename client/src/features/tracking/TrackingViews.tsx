import { useSearchParams } from 'react-router-dom';

import { usePermission } from '@/lib/usePermission';
import { HistoryPage } from '../tracking-history/HistoryPage';
import { LiveMapPage } from './LiveMapPage';
import { viewOf } from './trackingView';

export function TrackingRoute() {
  const [params] = useSearchParams();
  const canHistory = usePermission('tracking:history');
  return viewOf(params, 'live') === 'history' && canHistory ? <HistoryPage viewSwitch /> : <LiveMapPage />;
}
