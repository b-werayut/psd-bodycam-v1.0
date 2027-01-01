import { Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';

import type { TranslationKey } from '@/i18n/locales/th';
import type { SeverityTone } from './alertView';

export const SEVERITY_LABEL: Readonly<Record<SeverityTone, TranslationKey>> = {
  destructive: 'alerts.severity.3',
  warning: 'alerts.severity.2',
  info: 'alerts.severity.1',
};

export const SEVERITY_ICON: Readonly<Record<SeverityTone, LucideIcon>> = {
  destructive: OctagonAlert,
  warning: TriangleAlert,
  info: Info,
};

export const SEVERITY_SURFACE: Readonly<Record<SeverityTone, string>> = {
  destructive: 'bg-destructive-soft text-destructive-ink',
  warning: 'bg-warning-soft text-warning-foreground',
  info: 'bg-info-soft text-info-ink',
};
