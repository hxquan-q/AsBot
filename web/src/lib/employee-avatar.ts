// The avatars of digital employees: eight preset portraits bundled with the
// WebUI, or an image an admin uploaded. A bot stores its choice in the
// Business System adapter's `workbench_avatar` setting as `preset:<id>` or
// `image:<file key>`; without one, the bot gets a preset picked from its uuid.
import admin from '@/app/assets/employee-avatars/admin.webp';
import finance from '@/app/assets/employee-avatars/finance.webp';
import maint from '@/app/assets/employee-avatars/maint.webp';
import ops from '@/app/assets/employee-avatars/ops.webp';
import qa from '@/app/assets/employee-avatars/qa.webp';
import rd from '@/app/assets/employee-avatars/rd.webp';
import supply from '@/app/assets/employee-avatars/supply.webp';
import support from '@/app/assets/employee-avatars/support.webp';

/** Production operations, quality, R&D, supply chain, finance, administration, maintenance, customer service. */
export const EMPLOYEE_AVATAR_PRESETS = {
  ops,
  qa,
  rd,
  supply,
  finance,
  admin,
  maint,
  support,
} as const;

export type EmployeeAvatarPreset = keyof typeof EMPLOYEE_AVATAR_PRESETS;

/** The anchor of the admin avatar picker, for links that open a bot at it. */
export const EMPLOYEE_AVATAR_ANCHOR = 'workbench-avatar';

export const EMPLOYEE_AVATAR_PRESET_IDS = Object.keys(
  EMPLOYEE_AVATAR_PRESETS,
) as EmployeeAvatarPreset[];

export type EmployeeAvatar =
  { kind: 'preset'; id: EmployeeAvatarPreset } | { kind: 'image'; key: string };

// The upload route returns a storage key such as
// `v1/<hex>/<workspace>/<generation>/upload_image/<hex>/<hex>.<extension>`;
// the server checks its exact form, this only keeps odd values out.
const IMAGE_KEY =
  /^(?!.*\.\.)[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(png|jpe?g|gif|webp)$/i;

/** The stored setting as an avatar; null when unset or not a known form. */
export function parseEmployeeAvatar(value: unknown): EmployeeAvatar | null {
  if (typeof value !== 'string') return null;
  // As the server reads it: trimmed, presets by their own names only.
  const text = value.trim();
  if (text.startsWith('preset:')) {
    const id = text.slice('preset:'.length);
    return Object.hasOwn(EMPLOYEE_AVATAR_PRESETS, id)
      ? { kind: 'preset', id: id as EmployeeAvatarPreset }
      : null;
  }
  if (text.startsWith('image:')) {
    const key = text.slice('image:'.length);
    return IMAGE_KEY.test(key) ? { kind: 'image', key } : null;
  }
  return null;
}

/** The preset a bot without a chosen avatar gets: stable for its uuid. */
export function defaultEmployeeAvatar(seed: string): EmployeeAvatarPreset {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return EMPLOYEE_AVATAR_PRESET_IDS[
    Math.abs(hash) % EMPLOYEE_AVATAR_PRESET_IDS.length
  ];
}
