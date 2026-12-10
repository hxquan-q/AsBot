// Admin picker for a digital employee's avatar: one of the bundled presets or
// an uploaded image. The value follows the Business System adapter's
// `workbench_avatar` contract in `@/lib/employee-avatar`: '' (use the
// default), `preset:<id>` or `image:<file key>`.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Check,
  ImageOff,
  Loader2,
  RotateCcw,
  Upload,
  UserRound,
} from 'lucide-react';

import { httpClient } from '@/app/infra/http';
import { Button } from '@/components/ui/button';
import {
  EMPLOYEE_AVATAR_ANCHOR,
  EMPLOYEE_AVATAR_PRESET_IDS,
  EMPLOYEE_AVATAR_PRESETS,
  defaultEmployeeAvatar,
  parseEmployeeAvatar,
} from '@/lib/employee-avatar';
import { cn } from '@/lib/utils';

// Mirrors the checks of POST /api/v1/files/images, which validates the
// file name extension and a 10MB limit.
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const IMAGE_ACCEPT =
  '.png,.jpg,.jpeg,.gif,.webp,image/png,image/jpeg,image/gif,image/webp';

type UploadedImage =
  | { key: string; status: 'loaded'; url: string }
  | { key: string; status: 'failed' };

/**
 * Reads an uploaded image with the admin token. The object URL belongs to
 * the key it was loaded for and is revoked when the key changes or the
 * picker unmounts.
 */
export function useUploadedImage(key: string | null) {
  const [image, setImage] = useState<UploadedImage | null>(null);

  useEffect(() => {
    if (!key) return;
    let disposed = false;
    let objectUrl = '';
    const path = key.split('/').map(encodeURIComponent).join('/');

    httpClient
      .downloadFile(`/api/v1/files/image/${path}`)
      .then((response) => {
        if (disposed) return;
        objectUrl = URL.createObjectURL(response.data);
        setImage({ key, status: 'loaded', url: objectUrl });
      })
      .catch(() => {
        if (!disposed) setImage({ key, status: 'failed' });
      });

    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key]);

  return image?.key === key ? image : null;
}

export default function EmployeeAvatarPicker({
  value,
  onChange,
  onUploadingChange,
  botUuid,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  /** Picks the default preset shown while no avatar is chosen. */
  botUuid?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const uploadButtonRef = useRef<HTMLButtonElement>(null);
  const [uploading, setUploading] = useState(false);

  // The workbench's "change avatar" link opens the bot with this anchor.
  useEffect(() => {
    if (window.location.hash !== `#${EMPLOYEE_AVATAR_ANCHOR}`) return;
    uploadButtonRef.current?.focus({ preventScroll: true });
    rootRef.current?.scrollIntoView({ block: 'center' });
  }, []);

  const avatar = parseEmployeeAvatar(value);
  const uploaded = useUploadedImage(
    avatar?.kind === 'image' ? avatar.key : null,
  );
  const defaultPreset = botUuid ? defaultEmployeeAvatar(botUuid) : null;
  const selectedPreset = avatar?.kind === 'preset' ? avatar.id : null;

  const handleFile = async (file: File) => {
    const dot = file.name.lastIndexOf('.');
    const extension = dot === -1 ? '' : file.name.slice(dot + 1).toLowerCase();
    if (!IMAGE_EXTENSIONS.includes(extension)) {
      toast.error(t('employeeAvatar.invalidType'));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error(t('employeeAvatar.tooLarge'));
      return;
    }

    setUploading(true);
    onUploadingChange?.(true);
    try {
      const { file_key } = await httpClient.uploadImage(file);
      onChange(`image:${file_key}`);
    } catch (error) {
      toast.error(t('employeeAvatar.uploadFailed'), {
        description: (error as { msg?: string })?.msg,
      });
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  };

  let preview;
  if (avatar?.kind === 'image') {
    preview =
      uploaded?.status === 'loaded' ? (
        <img
          src={uploaded.url}
          alt={t('employeeAvatar.uploadedImage')}
          className="size-full object-cover"
        />
      ) : uploaded?.status === 'failed' ? (
        <ImageOff
          role="img"
          aria-label={t('employeeAvatar.loadFailed')}
          className="size-7 text-muted-foreground"
        />
      ) : (
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      );
  } else {
    const presetId = avatar?.id ?? defaultPreset;
    preview = presetId ? (
      <img
        src={EMPLOYEE_AVATAR_PRESETS[presetId]}
        alt={t(`employeeAvatar.presets.${presetId}`)}
        className="size-full object-cover"
      />
    ) : (
      <UserRound aria-hidden className="size-8 text-muted-foreground" />
    );
  }

  return (
    // The padding keeps the selection rings clear of the form's overflow clip.
    <div
      ref={rootRef}
      id={EMPLOYEE_AVATAR_ANCHOR}
      className={cn('scroll-mt-24 space-y-4 p-1', className)}
    >
      <div className="flex items-center gap-4">
        <div className="relative shrink-0">
          <div className="grid size-20 place-items-center overflow-hidden rounded-2xl border bg-muted">
            {preview}
          </div>
          {!avatar && (
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border bg-background px-2 py-0.5 text-[11px] leading-none whitespace-nowrap text-muted-foreground shadow-xs">
              {t('employeeAvatar.default')}
            </span>
          )}
        </div>

        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept={IMAGE_ACCEPT}
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void handleFile(file);
              }}
            />
            <Button
              ref={uploadButtonRef}
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              aria-busy={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
              {uploading
                ? t('employeeAvatar.uploading')
                : t('employeeAvatar.upload')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!value || uploading}
              onClick={() => onChange('')}
            >
              <RotateCcw />
              {t('employeeAvatar.reset')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('employeeAvatar.hint')}
          </p>
        </div>
      </div>

      <div
        role="group"
        aria-label={t('employeeAvatar.presetsLabel')}
        className="grid w-fit grid-cols-4 gap-3"
      >
        {EMPLOYEE_AVATAR_PRESET_IDS.map((id) => {
          const selected = selectedPreset === id;
          const label = t(`employeeAvatar.presets.${id}`);
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-pressed={selected}
              title={label}
              disabled={uploading}
              onClick={() => onChange(`preset:${id}`)}
              className={cn(
                'relative size-14 shrink-0 cursor-pointer overflow-hidden rounded-xl border bg-muted transition-all sm:size-16',
                'hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md',
                'focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none',
                'disabled:pointer-events-none disabled:opacity-50',
                selected &&
                  'ring-primary ring-offset-background border-primary ring-2 ring-offset-2',
              )}
            >
              <img
                src={EMPLOYEE_AVATAR_PRESETS[id]}
                alt=""
                className="size-full object-cover"
              />
              {selected && (
                <span className="bg-primary text-primary-foreground absolute top-1 right-1 grid size-4 place-items-center rounded-full shadow-sm">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
