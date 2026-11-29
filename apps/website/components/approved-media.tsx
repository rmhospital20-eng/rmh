import Image from 'next/image';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { publicContent, demoPublic } from '../lib/live';
import { showcaseMedia } from '../lib/showcase';
/** An approved placement is used once; missing owner-supplied files produce a clean layout. */
export async function ApprovedMedia({
  slot,
  className = '',
  priority = false,
  fallback = null,
}: {
  slot: string;
  className?: string;
  priority?: boolean;
  fallback?: React.ReactNode;
}) {
  const approved = (await publicContent()).find((c) => c.mediaSlot === slot && c.mediaPath && c.mediaAlt);
  const illustration = demoPublic ? showcaseMedia[slot] : null;
  const entry =
    approved || (illustration ? { mediaPath: illustration.src, mediaAlt: illustration.alt } : null);
  if (!entry?.mediaPath) return fallback;
  const root = path.resolve(process.cwd(), 'public'),
    file = path.resolve(root, '.' + entry.mediaPath);
  if (!file.startsWith(root + path.sep)) return fallback;
  try {
    await access(file);
  } catch {
    return fallback;
  }
  return (
    <div className={`care-photo ${className}`}>
      <Image
        src={entry.mediaPath}
        alt={entry.mediaAlt!}
        fill
        sizes="(max-width: 760px) 100vw, 50vw"
        preload={priority}
        style={{ objectFit: 'cover' }}
      />
      {!approved && illustration && <span className="photo-caption">Illustrative · design preview</span>}
    </div>
  );
}
