import { useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TalkControl } from '@/features/talk/TalkControl';
import { browserSupportsTalk, TALK_PERMISSION, talkBlockerOf } from '@/features/talk/talkRules';
import { useTalkSession } from '@/features/talk/useTalkSession';
import { useTalkOccupancy } from '@/features/talk/useTalkOccupancy';
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import { usePermission } from '@/lib/usePermission';
import { cn } from '@/lib/utils';
import type { LiveTarget } from '../livePlayer';
import type { LiveSession } from '../streaming.api';
import { StreamPlayer } from './StreamPlayer';
import './live-stream-dialog.css';

export function LiveStreamDialog({ device, onClose, locationPanel, headerContext }: {
  device: LiveTarget;
  onClose: () => void;
  locationPanel?: ReactNode;
  headerContext?: ReactNode;
}) {
  const { t } = useLanguage();
  const deviceName = normalizedDeviceName(device.deviceName);
  const [liveSession, setLiveSession] = useState<LiveSession | null>(null);
  const [headerStatusSlot, setHeaderStatusSlot] = useState<HTMLDivElement | null>(null);
  const canTalk = usePermission(TALK_PERMISSION);
  const occupancy = useTalkOccupancy(canTalk && liveSession ? [liveSession.device.deviceCode] : []);
  const talk = useTalkSession(liveSession?.sessionToken ?? null, occupancy.onDeviceBusy);
  const talkBlocker = talkBlockerOf({
    canTalk,
    supported: browserSupportsTalk(window),
    liveReady: liveSession !== null,
  });

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent
        closeLabel={t('streaming.closeDialog')}
        onInteractOutside={locationPanel ? (event) => event.preventDefault() : undefined}
        onEscapeKeyDown={locationPanel ? (event) => event.preventDefault() : undefined}
        className={cn(
          'gap-0 overflow-x-hidden overflow-y-auto p-0 sm:w-[calc(100%-2rem)] sm:max-w-[67rem]',
          locationPanel && 'work-order-live-dialog overflow-hidden sm:max-w-[77rem] lg:max-w-[min(90rem,calc((88dvh-15.5rem)*16/9+23.25rem))]',
        )}
      >
        <DialogHeader className={cn(
          'mb-0 shrink-0 border-b border-border px-4 py-3 pr-14',
          locationPanel && 'work-order-live-dialog__header flex-row flex-wrap items-center gap-x-4 gap-y-2',
        )}>
          <div data-slot="device-identity" className={cn(
            'min-w-0',
            locationPanel && 'border-l-[3px] border-info pl-4',
          )}>
            <DialogTitle data-slot="device-identity-primary" className="truncate text-subheading">
              {deviceName ?? device.deviceCode}
            </DialogTitle>
            <span
              data-slot="device-identity-secondary"
              className="mt-0.5 block truncate text-xs text-muted-foreground"
            >
              {deviceName ? (
                <>
                  {t('streaming.identity.codePrefix')}{' '}
                  <span className="nwl-mono tabular-nums">{device.deviceCode}</span>
                </>
              ) : (
                t('streaming.identity.unnamed')
              )}
            </span>
          </div>
          {headerContext}
          {locationPanel ? (
            <div ref={setHeaderStatusSlot} className="work-order-live-dialog__status" />
          ) : null}
          <DialogDescription className="sr-only">{t('streaming.description')}</DialogDescription>
        </DialogHeader>

        <div className={cn(
          locationPanel && 'work-order-live-dialog__media min-h-0 overflow-y-auto overscroll-contain',
        )}>
          <StreamPlayer
            className="min-w-0"
            device={device}
            onSessionChange={setLiveSession}
            forceMuted={talk.state === 'active'}
            errorFeedback="toast"
            hideIdleHint
            hideAuditNotice={Boolean(locationPanel)}
            statusSlot={locationPanel ? headerStatusSlot : undefined}
          />
          {locationPanel}
        </div>

        <DialogFooter className={cn(
          'live-stream-dialog__footer shrink-0 flex-row items-center justify-between border-t border-border px-4 py-3 sm:justify-between',
          locationPanel && 'work-order-live-dialog__footer',
        )}>
          <div className="live-stream-dialog__talk">
            {canTalk ? <TalkControl talk={talk} blocker={talkBlocker} busyLabel={occupancy.labelFor(device.deviceCode)} /> : null}
          </div>
          <Button variant={locationPanel ? 'default' : 'outline'} onClick={onClose} className="min-w-24 shrink-0">
            {t('streaming.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
