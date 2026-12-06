// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/SidebarSection.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: only the label and the rows; the collapse caret, the
// section menu and the header action are dropped, and the label is not set in
// upper-case monospace so CJK labels read normally.
import type { ReactNode } from 'react';

interface SidebarSectionProps {
  label: string;
  children: ReactNode;
}

export function SidebarSection({ label, children }: SidebarSectionProps) {
  return (
    <section aria-label={label}>
      <div className="px-3 py-1.5">
        <div className="relative flex min-h-6 min-w-0 items-center gap-1">
          <h3
            data-slot="sidebar-group-label"
            className="text-muted-foreground truncate px-1 py-0.5 text-[11px] font-medium"
          >
            {label}
          </h3>
        </div>
      </div>
      <div className="mt-0.5 flex flex-col gap-0.5">{children}</div>
    </section>
  );
}
