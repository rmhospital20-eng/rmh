import 'server-only';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { demoPublic } from './live';
import {
  mediaDate,
  orderMedia,
  validVideoId,
  videoWatchUrl,
  type LocalText,
  type MediaImage,
  type MediaStory,
} from './media-contract';

type Asset = {
  id: string;
  path: string;
  preparedInPhase: number;
  sourcePixelsUsed: boolean;
  variant: string;
  status: string;
  sha256: string;
  dimensions: { width: number; height: number };
  alternativeText: LocalText;
};
type InventoryStory = {
  slug: string;
  title: LocalText;
  shortSummary: LocalText;
  editorialSummary: LocalText;
  sourceAttribution: string;
  category: string[];
  preparedAssetRefs: string[];
  publicationDate: string | null;
  eventDate: string | null;
  ownerReportedAnnouncementDate?: string;
  video?: { id: string; titleHi: string; durationSeconds: number | null };
  additionalVideos?: { id: string; titleHi: string; durationSeconds: number | null }[];
};
type Inventory = {
  stories: InventoryStory[];
  timeline: { date: string; dateType: string; storyRef: string; description: LocalText; status: string }[];
};
const root = () => path.resolve(process.cwd(), '../../');
function catalogue() {
  if (!demoPublic) throw new Error('Development media is unavailable');
  return {
    inventory: JSON.parse(
      readFileSync(path.join(root(), 'docs/website-content/media-inventory.json'), 'utf8'),
    ) as Inventory,
    assets: (
      JSON.parse(readFileSync(path.join(root(), 'docs/website-content/asset-manifest.json'), 'utf8')) as {
        assets: Asset[];
      }
    ).assets,
  };
}
const safe = (a: Asset) =>
  a.preparedInPhase === 2 &&
  a.sourcePixelsUsed === false &&
  ['card', 'card-mobile', 'social', 'video-poster'].includes(a.variant) &&
  a.status === 'SAMPLE';
/** Manifest IDs only. Never serves a clipping, contact sheet, original or personal evidence. */
export function developmentMediaBytes(id: string) {
  if (!demoPublic || !/^[a-z0-9-]+$/.test(id)) return null;
  const asset = catalogue().assets.find((a) => a.id === id);
  if (!asset || !safe(asset)) return null;
  const prefix = 'docs/website-content/prepared-media/';
  if (!asset.path.startsWith(prefix)) return null;
  const relative = asset.path.slice(prefix.length);
  if (!/^[A-Za-z0-9/_-]+\.webp$/.test(relative) || relative.includes('..')) return null;
  const allowed = realpathSync(path.join(process.cwd(), '../../docs/website-content/prepared-media'));
  const file = realpathSync(path.join(process.cwd(), '../../docs/website-content/prepared-media', relative));
  if (!file.startsWith(allowed + path.sep) || path.extname(file) !== '.webp') return null;
  const bytes = readFileSync(file);
  return createHash('sha256').update(bytes).digest('hex') === asset.sha256 ? bytes : null;
}
export function developmentMedia(): MediaStory[] {
  const { inventory, assets } = catalogue();
  const image = (id: string | undefined): MediaImage | undefined => {
    const a = assets.find((a) => a.id === id);
    return a && safe(a)
      ? {
          src: `/api/development-media/${a.id}`,
          width: a.dimensions.width,
          height: a.dimensions.height,
          alt: a.alternativeText,
          sample: true,
        }
      : undefined;
  };
  return orderMedia(
    inventory.stories.map((s, i) => {
      const card = image(s.preparedAssetRefs.find((id) => id.endsWith('-card')));
      const isPrison = s.slug.startsWith('sasaram-prison'),
        radio = s.category.includes('Radio');
      const provenance = {
        en: 'Printed newspaper date; event completion is not established.',
        hi: 'समाचारपत्र में छपी तारीख; आयोजन पूरा होने की पुष्टि नहीं है।',
      };
      const dates = [
        ...(s.publicationDate ? [{ date: s.publicationDate, type: 'coverage', provenance }] : []),
        ...(s.eventDate
          ? [
              {
                date: s.eventDate,
                type: 'announced-event',
                provenance: {
                  en: 'Announced for 09:00–17:00 IST, Middle School, Amri, Agrer; planned provisions only.',
                  hi: 'मध्य विद्यालय, अमरी, अगरेर में सुबह 9 से शाम 5 बजे तक घोषित; सुविधाएँ प्रस्तावित थीं।',
                },
              },
            ]
          : []),
        ...(radio
          ? [
              {
                date: null,
                type: 'undated',
                provenance: {
                  en: 'Original announcement has no printed calendar date. घूमता माइक्रोफोन, Akashvani Sasaram; scheduled 21:00 IST. Airing unconfirmed.',
                  hi: 'मूल घोषणा में कैलेंडर की तारीख नहीं है। घूमता माइक्रोफोन, आकाशवाणी सासाराम; निर्धारित समय रात 9 बजे। प्रसारण की पुष्टि नहीं।',
                },
              },
              {
                date: s.ownerReportedAnnouncementDate || null,
                type: 'announcement',
                provenance: {
                  en: 'Owner-reported date only; no dated screenshot available.',
                  hi: 'केवल स्वामी द्वारा बताई गई तारीख; तारीख वाला स्क्रीनशॉट उपलब्ध नहीं।',
                },
              },
            ]
          : []),
        ...(isPrison
          ? [
              {
                date: null,
                type: 'undated',
                provenance: {
                  en: 'Second clipping is undated; about 70 versus more than 100 may refer to different sessions. Hospital organizer role is unverified.',
                  hi: 'दूसरी कतरन बिना तारीख की है; लगभग 70 और 100 से अधिक अलग सत्रों के संदर्भ हो सकते हैं। अस्पताल की आयोजक भूमिका अपुष्ट है।',
                },
              },
            ]
          : []),
      ];
      const videos = [s.video, ...(s.additionalVideos || [])].flatMap((v, j) =>
        !v || !validVideoId(v.id)
          ? []
          : [
              {
                id: v.id,
                title: {
                  en: j
                    ? 'Memorial camp announcement'
                    : s.category.includes('Community Healthcare')
                      ? 'Memorial camp coverage'
                      : 'Historical doctor interview',
                  hi: v.titleHi,
                },
                publisher: { en: 'Bihar Darshan News', hi: 'बिहार दर्शन न्यूज़' },
                embed: false,
                sample: true,
                poster: image(`media-video-${v.id.toLowerCase()}-poster`),
                ...(v.durationSeconds ? { durationSeconds: v.durationSeconds } : {}),
              },
            ],
      );
      const sources = videos.map((v) => ({ title: v.title, url: videoWatchUrl(v.id)! }));
      const timeline = inventory.timeline
        .filter((t) => t.storyRef === s.slug)
        .map((t) => ({
          date: t.date,
          type: t.dateType,
          description: t.description,
          provenance:
            t.status === 'OWNER_PROVIDED'
              ? {
                  en: 'Owner-reported; independently unverified',
                  hi: 'स्वामी द्वारा बताया गया; स्वतंत्र पुष्टि बाकी',
                }
              : {
                  en: 'Historical source reference; publication approval pending',
                  hi: 'ऐतिहासिक स्रोत का संदर्भ; प्रकाशन की स्वीकृति बाकी',
                },
        }));
      const clips =
        !radio && card
          ? Array.from({ length: isPrison ? 2 : 1 }, (_, j) => ({
              id: `sample-${j + 1}`,
              title: {
                en: `Newspaper viewer demonstration${isPrison ? ` ${j + 1}` : ''}`,
                hi: `समाचारपत्र दर्शक का नमूना${isPrison ? ` ${j + 1}` : ''}`,
              },
              attribution: {
                en: isPrison && j ? 'Undated clipping — publisher unconfirmed' : s.sourceAttribution,
                hi:
                  isPrison && j
                    ? 'बिना तारीख की कतरन — प्रकाशक अपुष्ट'
                    : s.sourceAttribution === 'Bihar Darshan News'
                      ? 'बिहार दर्शन न्यूज़'
                      : 'दैनिक भास्कर',
              },
              quality: {
                en: 'Neutral graphic only. Original clipping withheld pending rights/privacy approval. Zoom does not improve source resolution.',
                hi: 'केवल तटस्थ चित्र। अधिकार और गोपनीयता की स्वीकृति तक मूल कतरन रोकी गई है। ज़ूम से स्रोत का रिज़ॉल्यूशन नहीं बढ़ता।',
              },
              image: card,
            }))
          : [];
      return {
        slug: s.slug,
        title: s.title,
        summary: s.shortSummary,
        body: isPrison
          ? {
              en: 'A Dainik Bhaskar report dated 7 July 2023 describes an IMA Rohtas medical camp at Sasaram divisional jail and names Dr. Ambedkar Ranjan among the participating doctors. The dated report refers to more than 100 inmates, while a separate undated clipping refers to about 70. These accounts are presented separately because they may describe different sessions.',
              hi: '7 जुलाई 2023 की दैनिक भास्कर की रिपोर्ट में सासाराम मंडल कारा में आईएमए रोहतास के चिकित्सा शिविर और भाग लेने वाले चिकित्सकों में डॉ. अंबेडकर रंजन का उल्लेख है। तारीख वाली रिपोर्ट में 100 से अधिक बंदियों और एक अलग बिना तारीख की कतरन में लगभग 70 का उल्लेख है। दोनों विवरण अलग प्रस्तुत हैं क्योंकि वे अलग सत्रों के संदर्भ हो सकते हैं।',
            }
          : s.editorialSummary,
        publisher: {
          en: s.sourceAttribution,
          hi: radio
            ? 'प्रसार भारती — आकाशवाणी सासाराम'
            : isPrison
              ? 'दैनिक भास्कर; दूसरा प्रकाशक अपुष्ट'
              : 'बिहार दर्शन न्यूज़',
        },
        categories: [
          ...(radio ? ['Radio' as const] : ['Newspaper' as const]),
          ...(videos.length ? ['Video' as const] : []),
          ...(isPrison || s.eventDate ? ['Health Camps' as const, 'Community Healthcare' as const] : []),
        ],
        dates: dates.map(mediaDate).filter((d): d is NonNullable<typeof d> => !!d),
        order: [4, 1, 2, 3][i],
        featured: i === 1,
        draft: true,
        provisional: isPrison,
        image: card,
        clips,
        videos,
        sources,
        timeline,
        doctorSlug: 'dr-ambedkar-ranjan',
      };
    }),
  );
}
