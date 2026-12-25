import { Loader2, Mic, MicOff, PhoneCall, PhoneOff, X } from 'lucide-react';
import { useId, useState } from 'react';
import { formatPillClock } from '@/features/talk/talkRules';
import type { TalkSession } from '@/features/talk/useTalkSession';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';

export type WallTalkProps = {
  session: TalkSession | null;
  blocker: TranslationKey | null;
  busyLabel?: string | null;
  onStart: () => void;
};

export function WallTalk({ session, blocker, busyLabel, onStart }: WallTalkProps) {
  const { t } = useLanguage();
  const statusId = useId();
  const [dismissed, setDismissed] = useState(false);
  const state = session?.state;
  const progress = state === 'requesting-mic' ? 'talk.requestingMic'
    : state === 'connecting' ? 'talk.connecting' : state === 'ending' ? 'talk.ending' : null;
  if (session && (progress || state === 'active')) {
    const mute = t(session.muted ? 'talk.unmute' : 'talk.mute');
    const stop = t(state === 'active' ? 'talk.hangUp' : 'talk.cancel');
    return (
      <div data-slot="live-wall-talk" className="flex items-center gap-0.5">
        {progress ? (
          <span role="status" className="wall-message flex items-center gap-2">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />{t(progress)}
          </span>
        ) : (
          <button type="button" className="wall-tool wall-mic" aria-label={mute} title={mute}
            aria-pressed={session.muted} onClick={session.toggleMute}>
            {session.muted ? <MicOff /> : <Mic />}
            <span>{formatPillClock(session.elapsedSeconds)}</span>
          </button>
        )}
        <button type="button" className="wall-tool wall-end" aria-label={stop} title={stop}
          disabled={state === 'ending'} onClick={session.hangUp}><PhoneOff /></button>
      </div>
    );
  }

  const notice = session?.notice;
  const label = t(state === 'error' ? 'talk.retry' : 'talk.startToCamera');
  return (
    <div data-slot="live-wall-talk">
      {busyLabel ? (
        <span id={statusId} role="status" className="wall-message wall-speaker" title={busyLabel}>
          <PhoneCall aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{busyLabel}</span>
        </span>
      ) : !dismissed && notice && !('key' in notice && notice.key === 'talk.ended.1000') ? (
        <div role="alert" className="wall-message flex items-center justify-between gap-1">
          {'text' in notice ? notice.text : t(notice.key, notice.params)}
          <button type="button" className="wall-tool" aria-label={t('common.close')} onClick={() => setDismissed(true)}><X /></button>
        </div>
      ) : null}
      <button type="button" className="wall-tool wall-mic" aria-label={label} disabled={!!blocker || !!busyLabel}
        aria-describedby={busyLabel ? statusId : undefined}
        title={busyLabel ?? (blocker ? t(blocker) : label + ' · ' + t('talk.headsetHint'))}
        onClick={() => { setDismissed(false); onStart(); }}>
        <Mic /><span>{t(state === 'error' ? 'talk.retry' : 'liveWall.talk.short')}</span>
      </button>
    </div>
  );
}
