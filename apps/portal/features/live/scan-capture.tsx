'use client';
import { useRef, useState } from 'react';
import { Button, L } from '@hms/ui';
import { MAX_SCAN_PAGES } from '@hms/core/documents/scan-pdf';

/** One captured page, already compressed on this device. `url` is an object URL for the thumbnail only. */
export type ScanPage = { id: string; blob: Blob; url: string };

/** Longest edge and quality chosen so handwriting stays legible while a page is typically 200 to 500 KB. */
const EDGE = 1800;
const QUALITY = 0.72;
const FALLBACK_LIMIT = 1.5 * 1024 * 1024;

export function releaseScans(pages: ScanPage[]) {
  for (const p of pages) URL.revokeObjectURL(p.url);
}
const kb = (n: number) =>
  n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';

/** Upright, downscaled JPEG on a white background. Falls back to the original only when it is already small. */
export async function compressPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', QUALITY),
    );
  } catch {
    if ((file.type === 'image/jpeg' || file.type === 'image/png') && file.size <= FALLBACK_LIMIT) return file;
    throw new Error('This photo could not be prepared. Retake it, or choose a JPEG or PNG image.');
  }
}

export function ScanCapture({
  pages,
  onChange,
  disabled = false,
}: {
  pages: ScanPage[];
  onChange: (pages: ScanPage[]) => void;
  disabled?: boolean;
}) {
  const camera = useRef<HTMLInputElement>(null),
    gallery = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false),
    [error, setError] = useState('');
  const total = pages.reduce((sum, p) => sum + p.blob.size, 0);
  const full = pages.length >= MAX_SCAN_PAGES;
  async function add(files: FileList | null) {
    if (!files || !files.length) return;
    setError('');
    setWorking(true);
    const next = [...pages];
    try {
      for (const file of Array.from(files)) {
        if (next.length >= MAX_SCAN_PAGES) {
          setError(`You can add up to ${MAX_SCAN_PAGES} pages.`);
          break;
        }
        const blob = await compressPhoto(file);
        next.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob) });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This photo could not be prepared.');
    } finally {
      onChange(next);
      setWorking(false);
      if (camera.current) camera.current.value = '';
      if (gallery.current) gallery.current.value = '';
    }
  }
  function remove(id: string) {
    const gone = pages.find((p) => p.id === id);
    if (gone) URL.revokeObjectURL(gone.url);
    onChange(pages.filter((p) => p.id !== id));
  }
  function move(index: number, by: -1 | 1) {
    const next = [...pages];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  }
  const busy = disabled || working;
  return (
    <div className="scan-capture stack">
      <div className="live-actions">
        <Button type="button" icon="plus" disabled={busy || full} onClick={() => camera.current?.click()}>
          <L en="Take photo" hi="फ़ोटो लें" />
        </Button>
        <Button
          type="button"
          variant="secondary"
          icon="file"
          disabled={busy || full}
          onClick={() => gallery.current?.click()}
        >
          <L en="Choose from gallery" hi="गैलरी से चुनें" />
        </Button>
      </div>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        aria-label="Take a photo of the prescription page"
        onChange={(e) => void add(e.target.files)}
      />
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Choose prescription page images"
        onChange={(e) => void add(e.target.files)}
      />
      {working && (
        <p role="status" className="scan-hint">
          <L en="Preparing photo…" hi="फ़ोटो तैयार हो रही है…" />
        </p>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {pages.length > 0 && (
        <>
          <ol className="scan-pages">
            {pages.map((p, i) => (
              <li key={p.id} className="scan-page">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL of the page just captured */}
                <img src={p.url} alt={`Page ${i + 1}`} />
                <span className="scan-page-meta">
                  <strong>
                    <L en="Page" hi="पृष्ठ" /> {i + 1}
                  </strong>
                  <small>{kb(p.blob.size)}</small>
                </span>
                <span className="scan-page-actions">
                  <button
                    type="button"
                    aria-label={`Move page ${i + 1} earlier`}
                    disabled={busy || i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move page ${i + 1} later`}
                    disabled={busy || i === pages.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove page ${i + 1}`}
                    disabled={busy}
                    onClick={() => remove(p.id)}
                  >
                    ✕
                  </button>
                </span>
              </li>
            ))}
          </ol>
          <p className="scan-hint">
            {pages.length} / {MAX_SCAN_PAGES} <L en="pages" hi="पृष्ठ" /> · {kb(total)}
          </p>
        </>
      )}
    </div>
  );
}
