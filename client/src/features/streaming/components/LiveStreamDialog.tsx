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
import { useLanguage } from '@/i18n/useLanguage';
import { normalizedDeviceName } from '@/lib/deviceName';
import { usePermission } from '@/lib/usePermission';
import { cn } from '@/lib/utils';
import type { LiveTarget } from '../livePlayer';
import type { LiveSession } from '../streaming.api';
import { StreamPlayer } from './StreamPlayer';
import './live-stream-dialog.css';

export function LiveStreamDialog({ device, onClose, locationPanel }: {
  device: LiveTarget;
  onClose: () => void;
  locationPanel?: ReactNode;
}) {
  const { t } = useLanguage();
  const deviceName = normalizedDeviceName(device.deviceName);
  const [liveSession, setLiveSession] = useState<LiveSession | null>(null);
  const canTalk = usePermission(TALK_PERMISSION);
  const talk = useTalkSession(liveSession?.sessionToken ?? null);
  const talkBlocker = talkBlockerOf({
    canTalk,
    supported: browserSupportsTalk(window),
    liveReady: liveSession !== null,
  });

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('streaming.closeDialog')}
        onInteractOutside={locationPanel ? (event) => event.preventDefault() : undefined}
        onEscapeKeyDown={locationPanel ? (event) => event.preventDefault() : undefined}
        className={cn(
          'gap-0 overflow-x-hidden overflow-y-auto p-0 sm:w-[calc(100%-2rem)] sm:max-w-[67rem]',
          locationPanel && 'work-order-live-dialog overflow-hidden sm:max-w-[77rem] lg:max-w-[min(77rem,calc(160dvh-2rem))]',
        )}
      >
        <DialogHeader className={cn(
          'mb-0 shrink-0 border-b border-border px-4 py-3 pr-14',
          locationPanel && 'work-order-live-dialog__header',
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
            hideIdleHint={Boolean(locationPanel)}
          />
          {locationPanel}
        </div>

        <DialogFooter className={cn(
          'shrink-0 border-t border-border px-4 py-3 sm:items-center sm:justify-between',
          locationPanel && 'work-order-live-dialog__footer flex-row items-center justify-between',
        )}>
          {locationPanel ? (
            <div className="work-order-live-dialog__talk">
              {canTalk ? <TalkControl talk={talk} blocker={talkBlocker} showLabel /> : null}
            </div>
          ) : canTalk ? <TalkControl talk={talk} blocker={talkBlocker} /> : <span />}
          <Button variant={locationPanel ? 'default' : 'outline'} onClick={onClose} className={cn('shrink-0', locationPanel && 'min-w-24')}>
            {t('streaming.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
