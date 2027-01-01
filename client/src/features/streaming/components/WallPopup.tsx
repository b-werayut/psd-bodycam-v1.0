import { useEffect, useRef, useState } from 'react';

type CapturableVideo = HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };

function tryCapture(source: CapturableVideo): MediaStream | undefined {
  try {
    return (source.captureStream ?? source.mozCaptureStream)?.call(source);
  } catch {
    return undefined;
  }
}

function readableCss(sheet: CSSStyleSheet): string | null {
  try {
    return Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n');
  } catch {
    return null;
  }
}

export function WallMirror({ source }: { source: HTMLVideoElement }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const target = video.current;
    const surface = canvas.current;
    const view = surface?.ownerDocument.defaultView;
    if (!target || !surface || !view) return;
    const stream = tryCapture(source);
    if (stream?.getVideoTracks().length) {
      target.srcObject = stream;
      return () => {
        target.srcObject = null;
        stream.getTracks().forEach((track) => track.stop());
      };
    }
    stream?.getTracks().forEach((track) => track.stop());
    const context = surface.getContext('2d');
    target.hidden = true;
    surface.hidden = false;
    let request: number;
    const paint = () => {
      if (source.readyState >= 2) {
        if (surface.width !== source.videoWidth || surface.height !== source.videoHeight) {
          surface.width = source.videoWidth;
          surface.height = source.videoHeight;
        }
        context?.drawImage(source, 0, 0);
      }
      request = view.requestAnimationFrame(paint);
    };
    paint();
    return () => view.cancelAnimationFrame(request);
  }, [source]);

  return <>
    <video ref={video} muted autoPlay playsInline className="absolute inset-0 size-full object-contain" />
    <canvas ref={canvas} hidden className="absolute inset-0 size-full object-contain" />
  </>;
}

export function useWallPopup(live: boolean, title: string) {
  const [popup, setPopup] = useState<Window | null>(null);
  const [blocked, setBlocked] = useState(false);

  const open = () => {
    const child = window.open('', '_blank', 'popup,width=880,height=540,resizable=yes');
    if (!child) return setBlocked(true);
    setBlocked(false);
    child.opener = null;
    const doc = child.document;
    doc.documentElement.className = document.documentElement.className;
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      const css = style instanceof HTMLLinkElement && style.sheet ? readableCss(style.sheet) : null;
      if (css === null) {
        doc.head.append(doc.importNode(style, true));
        continue;
      }
      const copy = doc.createElement('style');
      copy.textContent = css;
      doc.head.append(copy);
    }
    doc.body.style.cssText = 'margin:0;background:oklch(var(--media-stage));overflow:hidden';
    setPopup(child);
  };

  useEffect(() => {
    if (!popup) return;
    if (!live) return setPopup(null);
    popup.document.title = title;
    popup.document.documentElement.lang = document.documentElement.lang;
  }, [live, popup, title]);

  useEffect(() => {
    if (!popup) return;
    const restore = () => setPopup(null);
    const close = () => popup.close();
    popup.addEventListener('pagehide', restore);
    window.addEventListener('pagehide', close);
    return () => {
      popup.removeEventListener('pagehide', restore);
      window.removeEventListener('pagehide', close);
      close();
    };
  }, [popup]);

  return { popup, blocked, open, restore: () => setPopup(null), dismiss: () => setBlocked(false) };
}
