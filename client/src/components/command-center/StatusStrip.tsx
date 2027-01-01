import type { ReactNode } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Info,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

type StripTone = 'info' | 'success' | 'warning' | 'destructive';

interface StatusStripProps {
  tone: StripTone;
  title?: string;
  children: ReactNode;
  className?: string;
}

const TONE_ICON: Record<StripTone, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  destructive: CircleAlert,
};

export function StatusStrip({ tone, title, children, className }: StatusStripProps) {
  const Icon = TONE_ICON[tone];

  return (
    <Alert variant={tone} data-tone={tone} feedbackScope="operational" className={className}>
      <Icon aria-hidden="true" />
      <div>
        {title ? <AlertTitle>{title}</AlertTitle> : null}
        <AlertDescription>{children}</AlertDescription>
      </div>
    </Alert>
  );
}
