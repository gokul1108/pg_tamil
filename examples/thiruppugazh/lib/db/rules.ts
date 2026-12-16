import type { PoolClient } from './client.ts';
import { BUNDLE_SHA256, RULES_VERSION } from '@pg-tamil/wasm';

export async function ensureRulesVersion(c: PoolClient): Promise<void> {
  // Check the digest in the conflict handler so two imports cannot replace
  // each other's bundle. Preserve the timestamp of an already active version.
  const result = await c.query(
    `INSERT INTO rules_versions (version, profile, bundle_sha256, status, activated_at)
     VALUES ($1, 'literature', $2, 'active', now())
     ON CONFLICT (version) DO UPDATE SET profile = EXCLUDED.profile, status = 'active',
       activated_at = CASE WHEN rules_versions.status = 'active'
                           THEN coalesce(rules_versions.activated_at, now()) ELSE now() END
     WHERE rules_versions.bundle_sha256 = EXCLUDED.bundle_sha256`,
    [RULES_VERSION, BUNDLE_SHA256],
  );
  if (!result.rowCount) throw new Error('RulesBundleMismatch');
}
