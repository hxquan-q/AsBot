// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/SidebarSection.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: only the label and the rows; the collapse caret, the
// section menu and the header action are dropped, and the label is not set in
// upper-case monospace so CJK labels read normally; the label takes the
// shell's measured group-label size.
import type { ReactNode } from 'react';
import { SHELL_GROUP_LABEL } from '@/components/shell/shell-sidebar';
import { cn } from '@/lib/utils';

interface SidebarSectionProps {
  label: string;
  children: ReactNode;
}

export function SidebarSection({ label, children }: SidebarSectionProps) {
  return (
    <section aria-label={label} className="pt-3">
      <h3
        data-slot="sidebar-group-label"
        className={cn('mx-2 flex items-center truncate', SHELL_GROUP_LABEL)}
      >
        {label}
      </h3>
      <div className="flex flex-col gap-[3px]">{children}</div>
    </section>
  );
}
