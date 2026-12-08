import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SidebarProvider } from '@/components/ui/sidebar';
import { ShellBarContext, ShellBarSlotContext } from './shell-bar';

const SIDEBAR_STORAGE_KEY = 'sidebar_state';
// Below this width the pages need the room of the full sidebar.
const ROOMY = 1100;

/**
 * The one shell of the product, for employees and administrators: the sidebar
 * and the page side by side on one flat surface, as in the reference layout
 * (dev-docs/digital-employee/frontend-baseline.md), and beside them an
 * optional panel such as the assistant.
 */
export default function AppShell({
  children,
  side,
}: {
  children: ReactNode;
  side?: ReactNode;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [barEnd, setBarEnd] = useState<HTMLElement | null>(null);
  const [roomy, setRoomy] = useState(true);
  const [preferred, setPreferred] = useState(
    () => localStorage.getItem(SIDEBAR_STORAGE_KEY) !== 'false',
  );
  // Opening the sidebar while there is little room lasts until that changes.
  const [openAnyway, setOpenAnyway] = useState(false);

  useEffect(() => {
    if (!surface.current) return;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Without a panel beside it, the window decides as before.
        const next = width >= ROOMY || width >= window.innerWidth - 32;
        setRoomy(next);
        if (next) setOpenAnyway(false);
      });
    });
    observer.observe(surface.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <SidebarProvider
      className="bg-background"
      open={roomy ? preferred : openAnyway}
      remember={roomy}
      onOpenChange={roomy ? setPreferred : setOpenAnyway}
    >
      <ShellBarSlotContext.Provider value={setBarEnd}>
        <div
          ref={surface}
          data-slot="app-surface"
          className="relative isolate flex min-w-0 flex-1 overflow-hidden"
        >
          {children}
        </div>
      </ShellBarSlotContext.Provider>
      <ShellBarContext.Provider value={barEnd}>{side}</ShellBarContext.Provider>
    </SidebarProvider>
  );
}
