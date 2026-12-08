import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, ChevronRight, Search } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import {
  getCategoryLabel,
  groupByCategory,
} from '@/app/infra/entities/adapter-categories';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { IChooseAdapterEntity } from './ChooseEntity';
import CommunityMaintainedBadge from './CommunityMaintainedBadge';
import LegacyAdapterHelp from './LegacyAdapterHelp';

/**
 * The platforms a bot can connect to, as cards grouped by category, with a
 * search box; legacy adapters wait in a folded group at the end.
 */
export default function AdapterGallery({
  adapters,
  descriptions,
  value,
  onSelect,
  heading = true,
}: {
  adapters: IChooseAdapterEntity[];
  /** Adapter descriptions by adapter name. */
  descriptions: Record<string, string>;
  /** The chosen adapter. */
  value?: string;
  onSelect: (adapter: string) => void;
  /** Shows the title and explanation above the search box. */
  heading?: boolean;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const legacyAdapters = adapters.filter((adapter) => adapter.legacy);
  // A chosen legacy adapter is shown, not hidden in the folded group.
  const [showLegacy, setShowLegacy] = useState(() =>
    legacyAdapters.some((adapter) => adapter.value === value),
  );
  const query = search.trim().toLocaleLowerCase();
  const matches = (adapter: IChooseAdapterEntity) =>
    `${adapter.label} ${adapter.value} ${descriptions[adapter.value] ?? ''}`
      .toLocaleLowerCase()
      .includes(query);
  const groups = groupByCategory(
    adapters.filter((adapter) => !adapter.legacy && matches(adapter)),
  );
  const legacy = legacyAdapters.filter(matches);

  const searchBox = (
    <div className={cn('relative w-full', heading && 'sm:w-64')}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
        placeholder={t('bots.searchAdapters')}
        aria-label={t('bots.searchAdapters')}
        className="pl-9"
      />
    </div>
  );

  return (
    <section
      data-guide="bot-adapter"
      data-testid="adapter-gallery"
      className={cn('min-w-0', heading ? 'space-y-8 py-2' : 'space-y-6')}
    >
      {heading ? (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">
              {t('guidedTour.bot.adapter.title')}
            </h2>
            {searchBox}
          </div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {t('guidedTour.bot.adapter.description')}
          </p>
        </div>
      ) : (
        searchBox
      )}

      <div className={heading ? 'space-y-8' : 'space-y-6'}>
        {groups.length === 0 && legacy.length === 0 && (
          <p
            className="py-8 text-center text-sm text-muted-foreground"
            role="status"
          >
            {t('bots.noMatchingAdapters')}
          </p>
        )}
        {groups.map((group) => (
          <section
            key={group.categoryId ?? 'uncategorized'}
            data-adapter-category={group.categoryId ?? 'uncategorized'}
            className="space-y-3"
          >
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-semibold">
                {group.categoryId
                  ? getCategoryLabel(t, group.categoryId)
                  : t('bots.selectAdapter')}
              </h3>
              <span className="text-xs tabular-nums text-muted-foreground">
                {group.items.length}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((item) => (
                <AdapterCard
                  key={`${group.categoryId ?? 'uncategorized'}:${item.value}`}
                  adapter={item}
                  description={descriptions[item.value]}
                  selected={value === item.value}
                  onSelect={onSelect}
                />
              ))}
            </div>
          </section>
        ))}

        {legacy.length > 0 && (
          <section className="border-t pt-5" data-adapter-category="legacy">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowLegacy((open) => !open)}
                className="flex items-center gap-2 py-2 text-left text-sm font-medium text-muted-foreground hover:text-foreground"
                aria-expanded={showLegacy || !!query}
              >
                {showLegacy || query ? (
                  <ChevronDown className="size-4" />
                ) : (
                  <ChevronRight className="size-4" />
                )}
                {t('bots.legacyAdapters')}
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                  {legacy.length}
                </span>
              </button>
              <LegacyAdapterHelp />
            </div>
            {(showLegacy || !!query) && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {legacy.map((item) => (
                  <AdapterCard
                    key={`legacy:${item.value}`}
                    adapter={item}
                    description={descriptions[item.value]}
                    selected={value === item.value}
                    onSelect={onSelect}
                    legacy
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </section>
  );
}

function AdapterCard({
  adapter,
  description,
  selected,
  onSelect,
  legacy = false,
}: {
  adapter: IChooseAdapterEntity;
  description?: string;
  selected: boolean;
  onSelect: (adapter: string) => void;
  legacy?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={() => onSelect(adapter.value)}
      aria-pressed={selected}
      className={cn(
        'group flex min-h-28 min-w-0 items-center gap-4 rounded-lg border bg-background p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        legacy ? 'opacity-75 hover:opacity-100' : 'shadow-xs',
        selected &&
          cn(
            'border-primary bg-primary/5 ring-1 ring-primary',
            legacy && 'opacity-100',
          ),
      )}
    >
      <img
        src={httpClient.getAdapterIconURL(adapter.value)}
        alt=""
        className={cn(
          'size-11 shrink-0 rounded-md border bg-background object-contain p-1',
          legacy && 'grayscale',
        )}
      />
      <span className="min-w-0 flex-1">
        {legacy ? (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">
              {adapter.label}
            </span>
            <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              {t('bots.legacyAdapterBadge')}
            </span>
          </span>
        ) : (
          <span className="block truncate text-sm font-medium">
            {adapter.label}
          </span>
        )}
        {adapter.communityMaintained && (
          <CommunityMaintainedBadge className="mt-1" />
        )}
        <span className="mt-1 line-clamp-2 block text-xs leading-5 text-muted-foreground">
          {description}
        </span>
      </span>
      {selected ? (
        <Check className="size-4 shrink-0 text-primary" />
      ) : (
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
      )}
    </button>
  );
}
