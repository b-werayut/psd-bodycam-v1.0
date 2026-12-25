import { useId } from 'react';
import { Loader2, Mic, MicOff, PhoneCall } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { formatPillClock, formatTalkClock } from './talkRules';
import { TalkWaveform } from './TalkWaveform';
import type { TalkSession, TalkState } from './useTalkSession';

const PROGRESS_LABEL: Partial<Record<TalkState, TranslationKey>> = {
  'requesting-mic': 'talk.requestingMic',
  connecting: 'talk.connecting',
  ending: 'talk.ending',
};

type PillState = 'idle' | 'busy' | 'listening';

export function TalkControl({
  talk,
  blocker,
  busyLabel,
}: {
  talk: TalkSession;
  blocker: TranslationKey | null;
  busyLabel?: string | null;
}) {
  const { t } = useLanguage();
  const hintId = useId();
  const progress = PROGRESS_LABEL[talk.state];
  const listening = talk.state === 'active';
  const pillState: PillState = listening ? 'listening' : progress ? 'busy' : 'idle';

  const failed = talk.state === 'error';
  const notice =
    talk.notice
      ? 'text' in talk.notice
        ? talk.notice.text
        : t(talk.notice.key, talk.notice.params)
      : null;

  const pillLabel = t(listening ? 'talk.hangUp' : failed ? 'talk.retry' : 'talk.startToCamera');
  const muteLabel = t(talk.muted ? 'talk.unmute' : 'talk.mute');

  return (
    <div className="flex min-h-11 min-w-0 flex-wrap items-center gap-3">
      <div className="voice-pill-slot voice-pill-slot--labeled" data-state={pillState}>
        <button
          type="button"
          className="voice-pill voice-pill--labeled"
          data-state={pillState}
          data-muted={listening && talk.muted ? '' : undefined}
          disabled={pillState === 'busy' || (pillState === 'idle' && (blocker !== null || !!busyLabel))}
          aria-label={pillLabel}
          title={pillLabel}
          aria-describedby={pillState === 'idle' ? hintId : undefined}
          onClick={listening ? talk.hangUp : () => talk.start()}
        >
          <span className="voice-pill__capsule" aria-hidden="true" />
          <span className="voice-pill__label" aria-hidden="true">{pillLabel}</span>
          <TalkWaveform active={listening} muted={talk.muted} readLevel={talk.readLevel} />
          <span className="voice-pill__time" aria-hidden="true">
            {formatPillClock(talk.elapsedSeconds)}
          </span>
          <span className="voice-pill__glyph" aria-hidden="true">
            <span className="voice-pill__mic">
              <Mic className="size-5" strokeWidth={2} />
            </span>
            <span className="voice-pill__busy">
              {pillState === 'busy' ? (
                <Loader2 className="size-5 animate-spin motion-reduce:animate-none" />
              ) : null}
            </span>
            <span className="voice-pill__stop" />
          </span>
        </button>
      </div>

      {listening ? (
        <>
          <button
            type="button"
            className="voice-pill-aux"
            aria-pressed={talk.muted}
            aria-label={muteLabel}
            title={muteLabel}
            onClick={talk.toggleMute}
          >
            {talk.muted ? (
              <MicOff aria-hidden="true" className="size-[18px]" />
            ) : (
              <Mic aria-hidden="true" className="size-[18px]" />
            )}
          </button>
          <span
            role="meter"
            aria-label={t('talk.micLevel')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(talk.micLevel * 100)}
            className="sr-only"
          />
          <span className="sr-only">
            {t('talk.active', {
              elapsed: formatTalkClock(talk.elapsedSeconds),
              max: formatTalkClock(talk.maxSeconds ?? 0),
            })}
          </span>
        </>
      ) : progress ? (
        <>
          <span role="status" className="text-sm text-muted-foreground">
            {t(progress)}
          </span>
          {talk.state === 'connecting' ? (
            <Button type="button" variant="ghost" size="sm" onClick={talk.hangUp}>
              {t('talk.cancel')}
            </Button>
          ) : null}
        </>
      ) : busyLabel ? (
        <span id={hintId} role="status" className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-300">
          <PhoneCall aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate" title={busyLabel}>{busyLabel}</span>
        </span>
      ) : (
        <div id={hintId} className="min-w-0 text-xs">
          {notice ? (
            <p
              role={talk.state === 'error' ? 'alert' : 'status'}
              className={cn(
                'font-medium',
                talk.state === 'error' ? 'text-destructive' : 'text-foreground',
              )}
            >
              {notice}
            </p>
          ) : null}
          <p className="text-muted-foreground">{t(blocker ?? 'talk.headsetHint')}</p>
        </div>
      )}
    </div>
  );
}
