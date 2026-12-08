// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/SidebarShell.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: the pane can sit on either side (the task page's right
// panel uses it too), the sizes and the separator label are props, and the
// animated width reset (usePaneWidthReset) is dropped, and a closed pane is
// inert so its links cannot take focus; opening and closing slide over 300ms
// on the shared easing (none with reduced motion), a drag does not.
import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';

const WIDTH_STEP = 16;

export interface PaneSizes {
  default: number;
  min: number;
  max: number;
}

function clamp(width: number, sizes: PaneSizes) {
  return Math.min(sizes.max, Math.max(sizes.min, width));
}

function readStoredWidth(storageKey: string, sizes: PaneSizes) {
  const parsed = Number.parseInt(localStorage.getItem(storageKey) ?? '', 10);
  return Number.isFinite(parsed) ? clamp(parsed, sizes) : sizes.default;
}

interface SidebarShellProps {
  children: ReactNode;
  /** Whether the pane takes any space. */
  open: boolean;
  storageKey: string;
  sizes: PaneSizes;
  /** Accessible name of the resize handle. */
  resizeLabel: string;
  /** The side of the page the pane sits on; the handle is on its inner edge. */
  side?: 'left' | 'right';
  className?: string;
}

/** A pane with a stored width the employee drags, or sets with the arrow keys, Home and End. */
export function SidebarShell({
  children,
  open,
  storageKey,
  sizes,
  resizeLabel,
  side = 'left',
  className,
}: SidebarShellProps) {
  const [width, setWidth] = useState(() => readStoredWidth(storageKey, sizes));
  const [isResizing, setIsResizing] = useState(false);
  const widthRef = useRef(width);
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);
  // Dragging toward the page's middle widens a left pane and narrows a right one.
  const direction = side === 'left' ? 1 : -1;

  const commitWidth = useCallback(
    (nextWidth: number) => {
      const clamped = clamp(nextWidth, sizes);
      widthRef.current = clamped;
      setWidth(clamped);
      localStorage.setItem(storageKey, String(clamped));
    },
    [sizes, storageKey],
  );

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragState.current = {
        startX: event.clientX,
        startWidth: widthRef.current,
      };
      setIsResizing(true);
    },
    [],
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!dragState.current) return;
      const nextWidth =
        dragState.current.startWidth +
        direction * (event.clientX - dragState.current.startX);
      const clamped = clamp(nextWidth, sizes);
      widthRef.current = clamped;
      setWidth(clamped);
    },
    [direction, sizes],
  );

  const endResize = useCallback(() => {
    if (!dragState.current) return;
    dragState.current = null;
    setIsResizing(false);
    localStorage.setItem(storageKey, String(widthRef.current));
  }, [storageKey]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const keys: Record<string, number> = {
        ArrowLeft: width - direction * WIDTH_STEP,
        ArrowRight: width + direction * WIDTH_STEP,
        Home: sizes.min,
        End: sizes.max,
      };
      if (!(event.key in keys)) return;
      event.preventDefault();
      commitWidth(keys[event.key]);
    },
    [commitWidth, direction, sizes, width],
  );

  // Opening and closing slide the pane in on the shared easing, its content
  // keeping its width under the clip; a drag follows the pointer.
  return (
    <div
      className={cn(
        'relative h-full shrink-0 overflow-x-clip',
        !isResizing &&
          'ease-standard transition-[width] duration-300 motion-reduce:transition-none',
        className,
      )}
      style={{ width: open ? `${width}px` : '0px' }}
    >
      <div
        className={cn(
          'absolute inset-y-0 z-0 flex flex-col overflow-hidden',
          side === 'left' ? 'left-0' : 'right-0',
        )}
        style={{ width: `${width}px` }}
        inert={!open}
      >
        {children}
      </div>
      {open ? (
        <div
          role="separator"
          aria-label={resizeLabel}
          aria-orientation="vertical"
          aria-valuemin={sizes.min}
          aria-valuemax={sizes.max}
          aria-valuenow={width}
          tabIndex={0}
          data-dragging={isResizing ? '' : undefined}
          className="group absolute inset-y-0 z-20 cursor-col-resize touch-none outline-none"
          style={
            side === 'left' ? { right: -4, width: 8 } : { left: -4, width: 8 }
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onLostPointerCapture={endResize}
          onDoubleClick={() => commitWidth(sizes.default)}
          onKeyDown={handleKeyDown}
        >
          <div
            className={cn(
              'mx-auto h-full w-0.5 transition-colors',
              isResizing
                ? 'bg-ring'
                : 'group-hover:bg-ring group-focus-visible:bg-ring bg-transparent',
            )}
          />
        </div>
      ) : null}
    </div>
  );
}
