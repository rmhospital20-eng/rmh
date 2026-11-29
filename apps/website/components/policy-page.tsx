import { L } from '@hms/ui';
import { policyDrafts, type PolicyKind } from '@hms/types';
import { publicPolicies, publicSettings, hospitalName, demoPublic } from '../lib/live';
import { PolicyReader } from './policy-reader';
import { notFound } from 'next/navigation';
export async function PolicyPage({ kind, version }: { kind: PolicyKind; version?: string }) {
  const [all, settings] = await Promise.all([publicPolicies(), publicSettings()]);
  const versions = all.filter((p) => p.kind === kind),
    published = version ? versions.find((p) => p.version === version) : versions[0];
  if (version && !published) notFound();
  const localPreview = demoPublic || process.env.NODE_ENV !== 'production';
  if (!published && !localPreview)
    return (
      <section className="site-container site-section">
        <h1>{policyDrafts[kind].title}</h1>
        <p>
          <L
            en={
              'The approved policy is not available. Online booking remains closed. Please contact reception.'
            }
          />
        </p>
      </section>
    );
  return (
    <PolicyReader
      document={published || policyDrafts[kind]}
      versions={versions}
      settings={settings}
      hospitalName={settings.name || hospitalName}
    />
  );
}
