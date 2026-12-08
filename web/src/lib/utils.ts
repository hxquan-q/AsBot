import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The font sizes and shadows `global.css` adds to Tailwind's scales, so a size
// and a text colour in one class list are both kept, and a theme shadow
// replaces a component's default one instead of losing to it.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['caption', 'note', 'lead', 'heading', 'title', 'display'],
      shadow: ['card', 'raised', 'cta'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
