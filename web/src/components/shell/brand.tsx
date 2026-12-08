import { BriefcaseBusinessIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NAME } from '@/brand';

export const PRODUCT_NAME = NAME;

/** The product mark: a lucide icon on the primary color. */
export function BrandMark({
  size = 24,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={cn(
        'bg-primary text-primary-foreground flex shrink-0 items-center justify-center rounded-[28%]',
        className,
      )}
    >
      <BriefcaseBusinessIcon
        style={{ width: size * 0.58, height: size * 0.58 }}
      />
    </span>
  );
}

/** The mark followed by the product name, as in the sidebar and the login header. */
export function BrandLogo({
  markSize = 24,
  className,
}: {
  markSize?: number;
  className?: string;
}) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <BrandMark size={markSize} />
      <span className="text-heading truncate font-semibold tracking-tight">
        {PRODUCT_NAME}
      </span>
    </span>
  );
}
