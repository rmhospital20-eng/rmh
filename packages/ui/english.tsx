import * as React from 'react';
import { createUI } from './factory';
export { brand, faviconLinks } from './brand';
export function L({ en }: { en: string; hi?: string }) {
  return <>{en}</>;
}
function Localized({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
function LanguageLink({
  href,
  children,
  className,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}
export const { Icon, Brand, Button, Badge, Empty, Notice, Avatar, Field, SectionHeading } = createUI({
  L,
  Localized,
  LanguageLink,
});
