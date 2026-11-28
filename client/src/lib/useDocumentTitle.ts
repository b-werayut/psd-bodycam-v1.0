import { useEffect } from 'react';

/** Page headings also identify the current task in browser tabs and history. */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · PSD Body Worn Camera`;
  }, [title]);
}
