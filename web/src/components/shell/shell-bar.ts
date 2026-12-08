import { createContext } from 'react';

/** Where the assistant puts its button: the end of the page header. */
export const ShellBarContext = createContext<HTMLElement | null>(null);

/** Set by AppShell; the page header hands it the element at its end. */
export const ShellBarSlotContext = createContext<
  ((element: HTMLElement | null) => void) | null
>(null);

/** Where a page that needs all the room puts its own controls: the top bar. */
export const PageHeaderContext = createContext<HTMLElement | null>(null);
