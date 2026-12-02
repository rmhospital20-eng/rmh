import { createUI } from './factory';
import { L, Localized, LanguageLink } from './locale';
export {
  EnglishScope,
  LanguageProvider,
  L,
  Localized,
  LanguageSwitch,
  LanguageLink,
  useLanguage,
  translate,
  changeLanguage,
} from './locale';
export { brand, brandingAsset, faviconLinks, hospitalDisplayText } from './brand';
export const { Icon, Brand, Button, Badge, Empty, Notice, Avatar, Field, SectionHeading } = createUI({
  L,
  Localized,
  LanguageLink,
});

export { hospitalConversion } from './analytics';
