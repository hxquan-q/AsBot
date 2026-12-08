// A digital employee's avatar on the admin pages. The workbench's
// `EmployeeIcon` reads uploaded images with the employee's token; here they
// are read with the admin token, as the avatar picker does.
import { BotIcon } from 'lucide-react';
import { useUploadedImage } from '@/components/employee-avatar/EmployeeAvatarPicker';
import {
  EMPLOYEE_AVATAR_PRESETS,
  defaultEmployeeAvatar,
  parseEmployeeAvatar,
} from '@/lib/employee-avatar';
import { cn } from '@/lib/utils';

const SIZES = {
  sm: 'size-8 rounded-lg',
  md: 'size-11 rounded-xl',
  lg: 'size-14 rounded-2xl',
};

export default function EmployeeAvatar({
  botUuid,
  value,
  size = 'md',
  className,
}: {
  botUuid: string;
  /** The `workbench_avatar` setting. */
  value: unknown;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const avatar = parseEmployeeAvatar(value);
  const uploaded = useUploadedImage(
    avatar?.kind === 'image' ? avatar.key : null,
  );
  const preset = EMPLOYEE_AVATAR_PRESETS[defaultEmployeeAvatar(botUuid)];
  const src =
    avatar?.kind === 'preset'
      ? EMPLOYEE_AVATAR_PRESETS[avatar.id]
      : avatar?.kind === 'image'
        ? uploaded?.status === 'loaded'
          ? uploaded.url
          : preset
        : preset;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'bg-muted ring-border/60 grid shrink-0 place-items-center overflow-hidden ring-1 select-none ring-inset',
        SIZES[size],
        className,
      )}
    >
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          className="size-full object-cover"
        />
      ) : (
        <BotIcon className="text-muted-foreground size-1/2" />
      )}
    </span>
  );
}
