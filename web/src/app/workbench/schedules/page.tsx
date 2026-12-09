import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import {
  ScheduleList,
  type ScheduleListHandle,
} from '../components/schedule-list';
import {
  ScheduleKpis,
  ScheduleRunLog,
  useAllScheduleRuns,
} from '../components/schedule-overview';
import {
  PRIMARY_ACTION_CLASS,
  TitleSearch,
  WorkbenchPage,
} from '../components/workbench-page';
import { useWorkbench } from '../context';
import { useSchedules } from './use-schedules';

/**
 * The employee's scheduled tasks across all digital employees, laid out as
 * the approved cobalt schedules draft (dev-docs/digital-employee/
 * frontend-baseline.md, wb4) on the WorkBuddy automation page: the title
 * with a search and the New button, the plan and run tabs under it; the plan
 * tab shows the summary cards over the last seven days above the cards of
 * the schedules, the run tab the runs of all schedules.
 */
export default function WorkbenchSchedulesPage() {
  const { t } = useTranslation();
  const { bots } = useWorkbench();
  const list = useRef<ScheduleListHandle>(null);
  const schedules = useSchedules();
  const runs = useAllScheduleRuns(schedules.schedules);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('plans');
  return (
    <WorkbenchPage
      title={t('workbench.schedules.title')}
      testId="workbench-schedules"
      actions={
        <>
          <TitleSearch
            value={search}
            onChange={setSearch}
            label={t('workbench.schedules.search')}
          />
          <Button
            type="button"
            data-testid="workbench-schedule-new"
            disabled={!bots?.length}
            onClick={() => {
              setTab('plans');
              list.current?.create();
            }}
            className={cn('h-10 px-4', PRIMARY_ACTION_CLASS)}
          >
            <PlusIcon aria-hidden="true" />
            {t('workbench.schedules.new')}
          </Button>
        </>
      }
    >
      <Tabs value={tab} onValueChange={setTab} className="gap-5">
        <TabsList
          variant="line"
          className="border-border w-full justify-start gap-2 border-b p-0"
        >
          <TabsTrigger
            value="plans"
            data-testid="workbench-schedules-tab-plans"
            className="flex-none px-3 group-data-[orientation=horizontal]/tabs:after:bottom-[-2px]"
          >
            {t('workbench.schedules.tabs.plans')}
          </TabsTrigger>
          <TabsTrigger
            value="runs"
            data-testid="workbench-schedules-tab-runs"
            className="flex-none px-3 group-data-[orientation=horizontal]/tabs:after:bottom-[-2px]"
          >
            {t('workbench.schedules.tabs.runs')}
          </TabsTrigger>
        </TabsList>
        <TabsContent
          value="plans"
          forceMount
          className="data-[state=inactive]:hidden flex flex-col gap-5"
        >
          <ScheduleKpis schedules={schedules.schedules} runs={runs} />
          <ScheduleList
            ref={list}
            data={schedules}
            search={search}
            onClearSearch={() => setSearch('')}
            withNew={false}
            emptyText={t('workbench.schedules.empty')}
          />
        </TabsContent>
        <TabsContent value="runs">
          <ScheduleRunLog
            schedules={schedules.schedules}
            runs={runs}
            search={search}
          />
        </TabsContent>
      </Tabs>
    </WorkbenchPage>
  );
}
