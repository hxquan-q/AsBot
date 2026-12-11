import type { BundledPlugin } from '@/app/infra/entities/plugin';
import { isNewerVersion } from '@/app/utils/versionCompare';

export function installedBundle(
  catalog: BundledPlugin | undefined,
  source: string | undefined,
  installed: string | undefined,
  debug?: boolean,
): BundledPlugin | null {
  return catalog &&
    source === 'local' &&
    !debug &&
    installed &&
    catalog.bundled_update_base === installed
    ? catalog
    : null;
}

export function bundledUpgrade(
  catalog: BundledPlugin | undefined,
  source: string | undefined,
  installed: string | undefined,
  debug?: boolean,
): string | null {
  const bundle = installedBundle(catalog, source, installed, debug);
  return bundle && installed && isNewerVersion(bundle.version, installed)
    ? bundle.version
    : null;
}
