import 'server-only';
import { cache } from 'react';
import { demoPublic, publicMediaEntries, publicCatalog } from './live';
import { orderMedia, projectPublishedMedia, type MediaStory } from './media-contract';
export const publicMedia = cache(async (): Promise<MediaStory[]> => {
  if (process.env.NODE_ENV === 'development' && demoPublic)
    return (await import('./development-media')).developmentMedia();
  const [entries, catalog] = await Promise.all([publicMediaEntries(), publicCatalog()]);
  const stories = entries
    .map((e) => projectPublishedMedia(e, catalog?.doctors))
    .filter((s): s is MediaStory => !!s);
  return orderMedia([...new Map(stories.map((s) => [s.slug, s])).values()]);
});
