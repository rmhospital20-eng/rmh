'use client';
import { useEffect, useState } from 'react';
import { Button, Icon, L } from '@hms/ui';

type Info = { mime: string; pages: number };

/**
 * In-app viewer for an archived private document. Prescription scans can be read as page pictures (works on every phone)
 * or as the PDF; a plain photo is shown as a picture and a foreign PDF as a PDF. Every request goes through the same
 * per-read access check as a download, so nothing here widens who can see a file.
 */
export function ScanViewer({ id, onClose }: { id: string; onClose: () => void }) {
  const base = `/api/v2/documents/file/${encodeURIComponent(id)}`;
  const [info, setInfo] = useState<Info | null>(null),
    [error, setError] = useState(''),
    [mode, setMode] = useState<'picture' | 'pdf'>('picture'),
    [page, setPage] = useState(1),
    [zoom, setZoom] = useState(false);
  useEffect(() => {
    let active = true;
    fetch(base + '?info=1', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<Info>) : Promise.reject(new Error('unavailable'))))
      .then((i) => {
        if (!active) return;
        setInfo(i);
        setMode(i.mime === 'application/pdf' && i.pages === 0 ? 'pdf' : 'picture');
      })
      .catch(() => active && setError('This copy could not be opened. You may not have access to it.'));
    return () => {
      active = false;
    };
  }, [base]);
  const isPdf = info?.mime === 'application/pdf';
  const canPicture = !!info && (!isPdf || info.pages > 0);
  const pages = Math.max(1, info?.pages ?? 1);
  return (
    <section className="scan-viewer stack" aria-label="Document viewer">
      <div className="live-actions">
        {canPicture && isPdf && (
          <>
            <Button
              type="button"
              variant={mode === 'picture' ? 'primary' : 'secondary'}
              onClick={() => setMode('picture')}
            >
              <L en="Picture" hi="चित्र" />
            </Button>
            <Button
              type="button"
              variant={mode === 'pdf' ? 'primary' : 'secondary'}
              onClick={() => setMode('pdf')}
            >
              <L en="PDF" hi="पीडीएफ" />
            </Button>
          </>
        )}
        {info && (
          <a className="btn btn-secondary" href={base}>
            <Icon name="download" size={18} /> <L en="Download" hi="डाउनलोड" />
          </a>
        )}
        <Button type="button" variant="secondary" icon="close" onClick={onClose}>
          <L en="Close" hi="बंद करें" />
        </Button>
      </div>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {!info && !error && (
        <p role="status" className="scan-hint">
          <L en="Opening…" hi="खुल रहा है…" />
        </p>
      )}
      {info && mode === 'picture' && canPicture && (
        <>
          {pages > 1 && (
            <div className="live-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <L en="Previous page" hi="पिछला पृष्ठ" />
              </Button>
              <span className="scan-hint" aria-live="polite">
                <L en="Page" hi="पृष्ठ" /> {page} / {pages}
              </span>
              <Button
                type="button"
                variant="secondary"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                <L en="Next page" hi="अगला पृष्ठ" />
              </Button>
            </div>
          )}
          <div className={`scan-picture${zoom ? ' scan-zoomed' : ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked document page */}
            <img
              src={`${base}?page=${page}`}
              alt={`Document page ${page} of ${pages}`}
              onClick={() => setZoom(!zoom)}
            />
          </div>
          <p className="scan-hint">
            <L en="Tap the picture to zoom in or out." hi="ज़ूम करने के लिए चित्र पर टैप करें।" />
          </p>
        </>
      )}
      {info && (mode === 'pdf' || !canPicture) && isPdf && (
        <>
          <iframe className="scan-pdf" title="Document PDF" src={`${base}?inline=1`} />
          <p className="scan-hint">
            <a href={`${base}?inline=1`} target="_blank" rel="noopener noreferrer">
              <L en="Open the PDF in a new tab" hi="पीडीएफ नए टैब में खोलें" />
            </a>
          </p>
        </>
      )}
    </section>
  );
}
