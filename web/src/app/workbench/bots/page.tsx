import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkbench } from '../context';

/** The digital employees and personal assistants the employee may use. */
export default function WorkbenchBotsPage() {
  const { t } = useTranslation();
  const { bots } = useWorkbench();

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6">
        <div>
          <h1 className="text-xl font-semibold">{t('workbench.bots.title')}</h1>
          <p className="text-muted-foreground text-sm">
            {t('workbench.bots.description')}
          </p>
        </div>
        {bots === null ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-40 rounded-xl" />
            ))}
          </div>
        ) : bots.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {bots.map((bot) => (
              <Card key={bot.uuid}>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <CardTitle className="truncate">{bot.name}</CardTitle>
                    <Badge variant="secondary">
                      {t(`workbench.bots.kind.${bot.kind}`)}
                    </Badge>
                  </div>
                  <CardDescription className="line-clamp-3">
                    {bot.description || t('workbench.bots.noDescription')}
                  </CardDescription>
                </CardHeader>
                <CardFooter className="mt-auto">
                  <Button asChild size="sm">
                    <Link to={`/workbench?bot=${bot.uuid}`}>
                      {t('workbench.bots.start')}
                    </Link>
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            {t('workbench.bots.empty')}
          </p>
        )}
      </div>
    </div>
  );
}
