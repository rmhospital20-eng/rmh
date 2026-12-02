import { Button, L } from '@hms/ui';
import { PageHero } from './page-hero';
import { policyDrafts, type PolicyKind } from '@hms/types';
import { publicPolicies, publicSettings, hospitalName } from '../lib/live';
import { PolicyReader } from './policy-reader';
import { notFound } from 'next/navigation';
export async function PolicyPage({ kind, version }: { kind: PolicyKind; version?: string }) {
  const [all, settings] = await Promise.all([publicPolicies(), publicSettings()]);
  const versions = all.filter((p) => p.kind === kind),
    published = version ? versions.find((p) => p.version === version) : versions[0];
  if (version && !published) notFound();
  if (!published)
    return (
      <>
        <PageHero title={policyDrafts[kind].title} parts={['policies', kind]} />
        <section className="site-container site-section reading-width surface policy-empty">
          <p>
            <L
              en="Contact the hospital for policy information."
              hi="नीतियों की जानकारी के लिए अस्पताल से संपर्क करें।"
            />
          </p>
          <Button href="/contact" variant="secondary">
            <L en="Contact hospital" hi="अस्पताल से संपर्क करें" />
          </Button>
        </section>
      </>
    );
  return (
    <PolicyReader
      document={published}
      versions={versions}
      settings={settings}
      hospitalName={settings.name || hospitalName}
    />
  );
}
