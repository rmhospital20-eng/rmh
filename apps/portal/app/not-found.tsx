import { Button, Empty } from '@hms/ui';
export default function NotFound() {
  return (
    <main id="main" className="disabled-preview">
      <Empty title="Page not found" description="This page does not exist or is not available to you." />
      <Button href="/login">Go to sign in</Button>
    </main>
  );
}
