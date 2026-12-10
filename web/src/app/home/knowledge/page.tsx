import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { httpClient } from '@/app/infra/http/HttpClient';
import KBMigrationDialog from '@/app/home/knowledge/components/kb-migration-dialog/KBMigrationDialog';
import { useSidebarData } from '@/app/home/components/home-sidebar/SidebarDataContext';
import KBDetailContent from './KBDetailContent';
import { useCurrentWorkspace } from '@/app/infra/http';
import { Button } from '@/components/ui/button';
import {
  xiaoaiEngine,
  xiaoaiCreateUrl,
} from './components/kb-form/XiaoaiLibrarySelect';
import { BookMarked, UsersRound, LibraryBig } from 'lucide-react';
import EntityListPage from '@/app/home/components/entity-list/EntityListPage';
import { useCreateOptions } from '@/app/home/components/quick-actions/useCreateOptions';

export default function KnowledgePage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const detailId = searchParams.get('id');
  const { knowledgeBases, refreshKnowledgeBases, plugins } = useSidebarData();
  const workspace = useCurrentWorkspace();
  const manageXiaoai =
    workspace?.permissions.includes('resource.manage') &&
    plugins.some((p) => p.id === xiaoaiEngine);
  const { options } = useCreateOptions();

  // Migration dialog state — checked on page load regardless of detail view
  const [migrationDialogOpen, setMigrationDialogOpen] = useState(false);
  const [migrationInternalCount, setMigrationInternalCount] = useState(0);
  const [migrationExternalCount, setMigrationExternalCount] = useState(0);

  useEffect(() => {
    checkMigrationStatus();
  }, []);

  async function checkMigrationStatus() {
    try {
      const resp = await httpClient.getRagMigrationStatus();
      if (resp.needed) {
        setMigrationInternalCount(resp.internal_kb_count);
        setMigrationExternalCount(resp.external_kb_count);
        setMigrationDialogOpen(true);
      }
    } catch {
      // Silently ignore - migration check is non-critical
    }
  }

  function handleMigrationComplete() {
    refreshKnowledgeBases();
  }

  if (detailId) {
    return (
      <>
        <KBMigrationDialog
          open={migrationDialogOpen}
          onOpenChange={setMigrationDialogOpen}
          internalKbCount={migrationInternalCount}
          externalKbCount={migrationExternalCount}
          onMigrationComplete={handleMigrationComplete}
        />
        <KBDetailContent key={detailId} id={detailId} />
      </>
    );
  }

  return (
    <>
      <KBMigrationDialog
        open={migrationDialogOpen}
        onOpenChange={setMigrationDialogOpen}
        internalKbCount={migrationInternalCount}
        externalKbCount={migrationExternalCount}
        onMigrationComplete={handleMigrationComplete}
      />
      <EntityListPage
        title={t('knowledge.title')}
        headerActions={
          manageXiaoai && (
            <>
              <Button asChild variant="outline" size="sm">
                <Link
                  to={'/home/extensions?id=' + encodeURIComponent(xiaoaiEngine)}
                >
                  <UsersRound />
                  {t('knowledge.xiaoai.manage')}
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to={xiaoaiCreateUrl}>
                  <LibraryBig />
                  {t('knowledge.selectKnowledgeBases')}
                </Link>
              </Button>
            </>
          )
        }
        icon={BookMarked}
        items={knowledgeBases}
        refresh={refreshKnowledgeBases}
        itemRoute={(kb) => `/home/knowledge?id=${encodeURIComponent(kb.id)}`}
        itemIcon={(kb) => kb.emoji}
        create={options.find((option) => option.id === 'knowledge')}
      />
    </>
  );
}
