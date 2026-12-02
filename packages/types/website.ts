import type { LocalText, MediaDate } from './public-media';
export type WebsiteKind = 'page' | 'service' | 'article' | 'faq' | 'landing';
export type WebsiteStatus = 'draft' | 'medical_review' | 'approved' | 'published' | 'archived';
export type WebsiteMedia = {
  publisher: LocalText;
  categories: string[];
  dates: MediaDate[];
  provisional: boolean;
  imageAssetId?: string;
  socialAssetId?: string;
  clips: { assetId: string; title: LocalText; attribution: LocalText; quality: LocalText }[];
  videos: {
    id: string;
    title: LocalText;
    publisher: LocalText;
    durationSeconds?: number;
    posterAssetId?: string;
  }[];
  sources: { title: LocalText; url: string }[];
  timeline: { date: string | null; type: string; description: LocalText; provenance: LocalText }[];
  associatedDoctorId?: string;
  relatedIds?: string[];
  radio?: {
    programme: LocalText;
    station: LocalText;
    topic: LocalText;
    participants: LocalText;
    scheduledTime: LocalText;
  };
};
export type WebsiteDocument = {
  kind: WebsiteKind;
  slug: string;
  title: string;
  titleHi: string;
  summary: string;
  summaryHi: string;
  body: string;
  bodyHi: string;
  category: string;
  author: string;
  seoTitle: string;
  seoTitleHi: string;
  seoDescription: string;
  seoDescriptionHi: string;
  ogTitle: string;
  ogTitleHi: string;
  ogDescription: string;
  ogDescriptionHi: string;
  assetId: string;
  mediaSlot: string;
  featured: boolean;
  displayOrder: number;
  visible: boolean;
  startsAt: string;
  expiresAt: string;
  departmentId: string;
  doctorId: string;
  media?: WebsiteMedia;
};
export type WebsiteContentRow = {
  id: string;
  status: WebsiteStatus;
  revision: number;
  version: number;
  publishedRevision: number | null;
  document: WebsiteDocument;
  createdBy: string;
  editedBy: string;
  reviewedBy: string | null;
  updatedAt: string;
  translationStatus: string;
  reviewReference?: string;
  reviewerName?: string;
};
export type WebsiteAsset = {
  id: string;
  category: string;
  name: string;
  alt: string;
  altHi: string;
  source: string;
  width: number;
  height: number;
  bytes: number;
  status: 'pending' | 'reviewed' | 'approved' | 'revoked' | 'archived';
  version: number;
  createdBy: string;
  reviewedBy: string | null;
  reviewReference?: string;
  reviewerName?: string;
  uses: { id: string; title: string; status: string }[];
};
export type WebsiteDashboard = {
  totals?: Record<string, number>;
  items: WebsiteContentRow[];
  assets: WebsiteAsset[];
  doctors: { id: string; slug: string; name: string }[];
  departments: { id: string; name: string }[];
  activity: { action: string; resource_id: string; occurred_at: string; actor_user_id: string }[];
};
export const blankWebsiteDocument = (kind: WebsiteKind = 'page'): WebsiteDocument => ({
  kind,
  slug: '',
  title: '',
  titleHi: '',
  summary: '',
  summaryHi: '',
  body: '',
  bodyHi: '',
  category: '',
  author: '',
  seoTitle: '',
  seoTitleHi: '',
  seoDescription: '',
  seoDescriptionHi: '',
  ogTitle: '',
  ogTitleHi: '',
  ogDescription: '',
  ogDescriptionHi: '',
  assetId: '',
  mediaSlot: '',
  featured: false,
  displayOrder: 0,
  visible: true,
  startsAt: '',
  expiresAt: '',
  departmentId: '',
  doctorId: '',
});
export const blankWebsiteMedia = (): WebsiteMedia => ({
  publisher: { en: '', hi: '' },
  categories: ['Newspaper'],
  dates: [],
  provisional: false,
  clips: [],
  videos: [],
  sources: [],
  timeline: [],
  relatedIds: [],
});
