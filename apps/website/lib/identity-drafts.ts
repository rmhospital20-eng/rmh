import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { demoPublic } from './live';

/** Local review projection only. Never serialize the master, source notes or evidence. */
export function identityDrafts() {
  if (!demoPublic) throw new Error('Draft content is restricted to isolated local development');
  const root = path.resolve(process.cwd(), '../../docs/website-content');
  const master = JSON.parse(readFileSync(path.join(root, 'master-information.json'), 'utf8'));
  const content = JSON.parse(readFileSync(path.join(root, 'bilingual-content.json'), 'utf8'));
  return { master, content };
}
