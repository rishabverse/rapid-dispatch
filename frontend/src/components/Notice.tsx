import { useEffect } from 'react';

export interface Notice {
  kind: 'ok' | 'warn' | 'error';
  title: string;
  text: string;
}

/** The message bar above the board. Success messages clear themselves after 8 s. */
export function NoticeBar({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  useEffect(() => {
    if (notice.kind !== 'ok') return;
    const id = setTimeout(onDismiss, 8000);
    return () => clearTimeout(id);
  }, [notice, onDismiss]);

  const tone = notice.kind === 'ok' ? 'banner--ok' : notice.kind === 'warn' ? 'banner--warn' : '';
  return (
    <div className={`banner ${tone}`} role={notice.kind === 'ok' ? 'status' : 'alert'}>
      <span className="banner__title">{notice.title}</span>
      <span className="banner__text">{notice.text}</span>
      <button
        type="button"
        className="banner__close"
        aria-label="Dismiss message"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
