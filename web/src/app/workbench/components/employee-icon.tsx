// A digital employee's portrait: the preset or uploaded image an admin chose
// in the bot's settings, else one of the eight presets picked from its uuid
// (`@/lib/employee-avatar`). An uploaded image is read with the employee's
// token and kept as an object URL for the session; when the bot's image
// changes, the URL of the one before is released. When it cannot be read the
// default preset stands in.
import { useEffect, useState } from 'react';
import { BotIcon } from 'lucide-react';
import {
  EMPLOYEE_AVATAR_PRESETS,
  defaultEmployeeAvatar,
  parseEmployeeAvatar,
} from '@/lib/employee-avatar';
import { cn } from '@/lib/utils';
import { getBotAvatar, type WorkbenchBot } from '../api';

const SIZES = {
  xs: 'size-5 rounded-md',
  sm: 'size-7 rounded-lg',
  md: 'size-8 rounded-lg',
  lg: 'size-12 rounded-xl',
  xl: 'size-16 rounded-2xl',
  '2xl': 'size-20 rounded-2xl',
  '3xl': 'size-28 rounded-2xl',
};

// Uploaded images by `<bot uuid>:<key>`, fetched once per session.
const uploaded = new Map<string, Promise<string>>();

function uploadedUrl(botUuid: string, key: string): Promise<string> {
  const id = `${botUuid}:${key}`;
  let url = uploaded.get(id);
  if (!url) {
    // An image the bot no longer uses is not shown again.
    for (const [other, previous] of uploaded)
      if (other.startsWith(`${botUuid}:`)) {
        uploaded.delete(other);
        previous.then(
          (stale) => URL.revokeObjectURL(stale),
          () => {},
        );
      }
    url = getBotAvatar(botUuid, key).then((blob) => URL.createObjectURL(blob));
    // A failed read is tried again the next time the avatar is shown.
    url.catch(() => uploaded.delete(id));
    uploaded.set(id, url);
  }
  return url;
}

/**
 * The image URL of a bot's avatar, and its default preset, which stands in
 * until an upload is read or when it fails.
 */
function useAvatarSrc(bot: Pick<WorkbenchBot, 'uuid' | 'avatar'> | undefined): {
  src: string | undefined;
  fallback: string | undefined;
} {
  const avatar = parseEmployeeAvatar(bot?.avatar);
  const fallback = bot
    ? EMPLOYEE_AVATAR_PRESETS[defaultEmployeeAvatar(bot.uuid)]
    : undefined;
  const imageKey = avatar?.kind === 'image' ? avatar.key : null;
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  const botUuid = bot?.uuid;
  const id = botUuid && imageKey ? `${botUuid}:${imageKey}` : null;

  useEffect(() => {
    if (!botUuid || !imageKey) return;
    let live = true;
    uploadedUrl(botUuid, imageKey).then(
      (url) => live && setImage({ id: `${botUuid}:${imageKey}`, url }),
      // The default preset stays.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [botUuid, imageKey]);

  if (avatar?.kind === 'preset')
    return { src: EMPLOYEE_AVATAR_PRESETS[avatar.id], fallback };
  if (id && image?.id === id) return { src: image.url, fallback };
  return { src: fallback, fallback };
}

/** A digital employee's avatar picture. */
export function EmployeeIcon({
  bot,
  size = 'md',
  className,
}: {
  bot: Pick<WorkbenchBot, 'uuid' | 'name' | 'avatar'> | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { src, fallback } = useAvatarSrc(bot);
  const [broken, setBroken] = useState<string | null>(null);
  const shown =
    src !== broken ? src : fallback !== broken ? fallback : undefined;
  return (
    <span
      aria-hidden="true"
      data-slot="employee-icon"
      className={cn(
        'bg-muted ring-border/60 grid shrink-0 place-items-center overflow-hidden ring-1 select-none ring-inset',
        SIZES[size],
        className,
      )}
    >
      {shown ? (
        <img
          src={shown}
          alt=""
          draggable={false}
          decoding="async"
          onError={() => setBroken(shown)}
          className="size-full object-cover"
        />
      ) : (
        <BotIcon className="text-muted-foreground size-1/2" />
      )}
    </span>
  );
}
