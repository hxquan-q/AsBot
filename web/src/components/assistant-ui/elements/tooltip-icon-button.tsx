'use client';

// The assistant-ui registry item `tooltip-icon-button`
// (https://r.assistant-ui.com/tooltip-icon-button.json, for @assistant-ui/react
// 0.15.38; https://github.com/assistant-ui/assistant-ui, MIT License, see
// ../LICENSE).
// Modified for AsBot: the press gives way only when motion is not reduced.

import { type ComponentPropsWithRef, forwardRef } from 'react';
import { Slot } from 'radix-ui';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type TooltipIconButtonProps = ComponentPropsWithRef<typeof Button> & {
  tooltip: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
};

export const TooltipIconButton = forwardRef<
  HTMLButtonElement,
  TooltipIconButtonProps
>(({ children, tooltip, side = 'bottom', className, ...rest }, ref) => {
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            {...rest}
            className={cn(
              'aui-button-icon size-6 p-1 motion-safe:active:scale-90',
              className,
            )}
            ref={ref}
          >
            <Slot.Slottable>{children}</Slot.Slottable>
            <span className="aui-sr-only sr-only">{tooltip}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side={side}>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
});

TooltipIconButton.displayName = 'TooltipIconButton';
