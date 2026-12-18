import 'server-only';
import { cache } from 'react';
import { publicMediaEntries, publicCatalog } from './live';
import { orderMedia, projectPublishedMedia, type MediaStory } from './media-contract';
export const publicMedia = cache(async (): Promise<MediaStory[]> => {
  const [entries, catalog] = await Promise.all([publicMediaEntries(), publicCatalog()]);
  const stories = entries
    .map((e) => projectPublishedMedia(e, catalog?.doctors))
    .filter((s): s is MediaStory => !!s);
  return orderMedia([...new Map(stories.map((s) => [s.slug, s])).values()]);
});
