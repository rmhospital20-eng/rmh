import { L } from '@hms/ui';
import { Brand, Icon } from '@hms/ui';
// Recovery routes share the visual identity without registering the workforce PWA.
export function WorkforceHeader() {
  return (
    <header className="portal-header">
      <div className="portal-brand-lockup">
        <Brand href="/login" />
        <span className="portal-product-name">
          <L en={'Hospital workspace'} />
        </span>
      </div>
      <span className="portal-connection">
        <Icon name="shield" size={15} />
        Account recovery
      </span>
    </header>
  );
}
