import Image from 'next/image';
import { Icon } from '@hms/ui/english';
export function LoginVisual() {
  return (
    <div className="login-photo" data-protected-image>
      <Image
        src="/images/care-team.webp"
        alt="Illustrative hospital care team"
        fill
        sizes="(max-width: 900px) 1px, 48vw"
        priority
        style={{ objectFit: 'cover', objectPosition: 'center 35%' }}
      />
      <div className="login-photo-note">
        <Icon name="heart" size={20} />
        <span>People at the heart of every workflow.</span>
      </div>
      <small>AI-generated · Illustrative</small>
    </div>
  );
}
