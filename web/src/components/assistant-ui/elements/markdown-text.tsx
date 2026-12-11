'use client';

// The assistant-ui registry item `markdown-text`
// (https://r.assistant-ui.com/markdown-text.json, for
// @assistant-ui/react-markdown 0.14.26; https://github.com/assistant-ui/assistant-ui,
// MIT License, see ../LICENSE).
// Modified for AsBot: the code block's copy button label is translated
// (`workbench.thread.copy`); table headers and short cells do not wrap, and a
// table too wide for the reply scrolls sideways on a card with edge shades;
// images are not loaded and links open in a new tab without a referrer, since
// the text is written by a model that read business data; code takes the
// WebUI's 13px `text-note` size, and the copy icon's entrance its easing and
// reduced motion.

import '@assistant-ui/react-markdown/styles/dot.css';

import {
  type CodeHeaderProps,
  MarkdownTextPrimitive,
  type MarkdownTextPrimitiveProps,
  memoizeMarkdownComponents,
  useIsMarkdownCodeBlock,
} from '@assistant-ui/react-markdown';
import remarkGfm from 'remark-gfm';
import {
  type FC,
  isValidElement,
  memo,
  type ReactNode,
  useMemo,
  useState,
} from 'react';
import type { TextMessagePartProps } from '@assistant-ui/react';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { TooltipIconButton } from '@/components/assistant-ui/elements/tooltip-icon-button';
import { useCopyToClipboard } from '@/components/assistant-ui/hooks/use-copy-to-clipboard';
import { cn } from '@/lib/utils';

type MarkdownTextProps = Partial<TextMessagePartProps> & {
  components?: Parameters<typeof memoizeMarkdownComponents>[0];
  componentsByLanguage?: MarkdownTextPrimitiveProps['componentsByLanguage'];
};

// Cells at most this wide stay on one line: a state or name of up to six
// Chinese characters, a quantity or a date. Width counts Latin letters, with
// an East Asian character (U+2E80 on) as two.
const SHORT_CELL_WIDTH = 12;
// A single code without spaces or East Asian characters, such as an order or
// part number, stays on one line up to this width. Longer ones (addresses,
// paths) still wrap at their slashes and hyphens.
const CODE_CELL_WIDTH = 24;

const cellText = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(cellText).join('');
  if (isValidElement<{ children?: ReactNode }>(node))
    return cellText(node.props.children);
  return '';
};

const keepsOnOneLine = (node: ReactNode): boolean => {
  const text = cellText(node).trim();
  const width = [...text].reduce(
    (sum, char) => sum + ((char.codePointAt(0) ?? 0) >= 0x2e80 ? 2 : 1),
    0,
  );
  if (width <= SHORT_CELL_WIDTH) return true;
  return width <= CODE_CELL_WIDTH && !/[\s\u2e80-\uffff]/.test(text);
};

const isShallowEqual = (
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
) =>
  a !== undefined &&
  b !== undefined &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(b).every((key) => a[key] === b[key]);

const useShallowStable = <T extends Record<string, unknown> | undefined>(
  value: T,
): T => {
  const [stable, setStable] = useState(value);
  if (value !== stable && !isShallowEqual(stable, value)) {
    setStable(value);
    return value;
  }
  return stable;
};

const MarkdownTextImpl: FC<MarkdownTextProps> = ({
  components,
  componentsByLanguage,
}) => {
  const stableComponents = useShallowStable(components);
  const stableComponentsByLanguage = useShallowStable(componentsByLanguage);
  const markdownComponents = useMemo(() => {
    if (!stableComponents) return defaultComponents;
    return {
      ...defaultComponents,
      ...memoizeMarkdownComponents(stableComponents),
    };
  }, [stableComponents]);

  return (
    <MarkdownTextPrimitive
      remarkPlugins={[remarkGfm]}
      className="aui-md"
      components={markdownComponents}
      componentsByLanguage={stableComponentsByLanguage}
      defer
    />
  );
};

export const MarkdownText = memo(MarkdownTextImpl);

const CodeHeader: FC<CodeHeaderProps> = ({ language, code }) => {
  const { t } = useTranslation();
  const { isCopied, copyToClipboard } = useCopyToClipboard();
  const onCopy = () => {
    if (!code || isCopied) return;
    copyToClipboard(code);
  };

  return (
    <div className="aui-code-header-root border-border/70 bg-muted mt-3 flex items-center justify-between rounded-t-xl border border-b-0 py-1.5 ps-4 pe-2 text-note">
      <span className="aui-code-header-language text-foreground/80 lowercase">
        {language || 'plaintext'}
      </span>
      <TooltipIconButton tooltip={t('workbench.thread.copy')} onClick={onCopy}>
        {!isCopied && (
          <CopyIcon className="animate-in zoom-in-75 fade-in ease-standard duration-150 motion-reduce:animate-none" />
        )}
        {isCopied && (
          <CheckIcon className="animate-in zoom-in-50 fade-in ease-standard duration-200 motion-reduce:animate-none" />
        )}
      </TooltipIconButton>
    </div>
  );
};

const defaultComponents = memoizeMarkdownComponents({
  h1: ({ className, ...props }) => (
    <h1
      className={cn(
        'aui-md-h1 mt-5 mb-2 scroll-m-20 text-xl font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h2: ({ className, ...props }) => (
    <h2
      className={cn(
        'aui-md-h2 mt-5 mb-2 scroll-m-20 text-lg font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h3: ({ className, ...props }) => (
    <h3
      className={cn(
        'aui-md-h3 mt-4 mb-1.5 scroll-m-20 text-base font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h4: ({ className, ...props }) => (
    <h4
      className={cn(
        'aui-md-h4 mt-3.5 mb-1 scroll-m-20 text-base font-medium first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h5: ({ className, ...props }) => (
    <h5
      className={cn(
        'aui-md-h5 mt-3 mb-1 text-sm font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h6: ({ className, ...props }) => (
    <h6
      className={cn(
        'aui-md-h6 mt-3 mb-1 text-sm font-medium first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  p: ({ className, ...props }) => (
    <p
      className={cn(
        'aui-md-p my-3 leading-relaxed first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  // A link the model wrote opens in a new tab, without the page as referrer;
  // footnote links stay in the reply.
  a: ({ className, ...props }) => (
    <a
      className={cn(
        'aui-md-a text-primary hover:text-primary/80 underline underline-offset-2',
        className,
      )}
      {...props}
      {...(!props.href?.startsWith('#') && {
        target: '_blank',
        rel: 'noopener noreferrer',
      })}
    />
  ),
  blockquote: ({ className, ...props }) => (
    <blockquote
      className={cn(
        'aui-md-blockquote border-muted-foreground/30 text-muted-foreground my-3 border-s-2 ps-4',
        className,
      )}
      {...props}
    />
  ),
  ul: ({ className, ...props }) => (
    <ul
      className={cn(
        'aui-md-ul marker:text-muted-foreground my-3 ms-5 list-disc [&>li]:mt-1',
        className,
      )}
      {...props}
    />
  ),
  ol: ({ className, ...props }) => (
    <ol
      className={cn(
        'aui-md-ol marker:text-muted-foreground my-3 ms-5 list-decimal [&>li]:mt-1',
        className,
      )}
      {...props}
    />
  ),
  hr: ({ className, ...props }) => (
    <hr
      className={cn('aui-md-hr border-muted-foreground/20 my-3', className)}
      {...props}
    />
  ),
  // A reply or its reasoning is written by a model that read business data.
  // An image address it was tricked into writing would send that data out as
  // soon as the reply is shown, so images are not loaded (as in the admin
  // console's read-only view of a task).
  img: () => null,
  // A bordered, rounded table with a filled header row, row hover and
  // aligned digits, as the reference replies' tables.
  table: ({ className, ...props }) => (
    <div className="aui-md-table-wrapper border-border/70 scroll-shadow-x my-3 overflow-x-auto rounded-xl border">
      <table
        className={cn(
          'aui-md-table w-full border-collapse text-sm tabular-nums',
          className,
        )}
        {...props}
      />
    </div>
  ),
  th: ({ className, ...props }) => (
    <th
      className={cn(
        'aui-md-th bg-muted/60 border-border/70 border-b px-3.5 py-2.5 text-start font-medium whitespace-nowrap [[align=center]]:text-center [[align=right]]:text-right',
        className,
      )}
      {...props}
    />
  ),
  // Codes, dates, quantities and states stay on one line; other text wraps in
  // a column at least 6rem wide, and the wrapper scrolls when the table no
  // longer fits.
  td: ({ className, children, ...props }) => (
    <td
      className={cn(
        'aui-md-td px-3.5 py-2.5 text-start align-top [[align=center]]:text-center [[align=right]]:text-right',
        keepsOnOneLine(children) ? 'whitespace-nowrap' : 'min-w-24',
        className,
      )}
      {...props}
    >
      {children}
    </td>
  ),
  tr: ({ className, ...props }) => (
    <tr
      className={cn(
        'aui-md-tr border-border/60 border-b transition-colors last:border-b-0 [tbody_&]:hover:bg-muted/40',
        className,
      )}
      {...props}
    />
  ),
  li: ({ className, ...props }) => (
    <li className={cn('aui-md-li leading-relaxed', className)} {...props} />
  ),
  strong: ({ className, ...props }) => (
    <strong
      className={cn('aui-md-strong font-semibold', className)}
      {...props}
    />
  ),
  sup: ({ className, ...props }) => (
    <sup
      className={cn('aui-md-sup [&>a]:text-xs [&>a]:no-underline', className)}
      {...props}
    />
  ),
  pre: ({ className, ...props }) => (
    <pre
      className={cn(
        'aui-md-pre border-border/70 bg-muted/30 overflow-x-auto rounded-t-none rounded-b-xl border border-t-0 px-4 py-3.5 text-note leading-relaxed',
        className,
      )}
      {...props}
    />
  ),
  code: function Code({ className, ...props }) {
    const isCodeBlock = useIsMarkdownCodeBlock();
    return (
      <code
        className={cn(
          !isCodeBlock &&
            'aui-md-inline-code bg-muted rounded-md px-1.5 py-0.5 font-mono text-[0.85em]',
          className,
        )}
        {...props}
      />
    );
  },
  CodeHeader,
});
