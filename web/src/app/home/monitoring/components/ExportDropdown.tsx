import React, { useState } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import {
  Download,
  FileText,
  Database,
  AlertCircle,
  Users,
  Layers,
  ThumbsUp,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { backendClient } from '@/app/infra/http';
import { resolveMonitoringWindow } from '../utils/dateUtils';
import { FilterState } from '../types/monitoring';

export type ExportType =
  | 'messages'
  | 'llm-calls'
  | 'embedding-calls'
  | 'errors'
  | 'sessions'
  | 'feedback';

interface ExportDropdownProps {
  filterState: FilterState;
  feedbackQuery: string;
}

export function ExportDropdown({
  filterState,
  feedbackQuery,
}: ExportDropdownProps) {
  const { t } = useTranslation();
  const [exporting, setExporting] = useState<ExportType | null>(null);

  const feedbackParams = new URLSearchParams(feedbackQuery);
  const rating = feedbackParams.get('feedbackType');

  const handleExport = async (type: ExportType) => {
    setExporting(type);
    try {
      const params =
        type === 'feedback'
          ? new URLSearchParams(feedbackQuery)
          : new URLSearchParams(
              resolveMonitoringWindow(
                filterState.timeRange,
                filterState.customDateRange,
              ),
            );
      if (type !== 'feedback') {
        filterState.selectedBots.forEach((id) => params.append('botId', id));
        filterState.selectedPipelines.forEach((id) =>
          params.append('pipelineId', id),
        );
      }
      params.set('type', type);

      // Use backendClient's downloadFile method for blob response
      const response = await backendClient.downloadFile(
        `/api/v1/monitoring/export?${params.toString()}`,
      );

      if (response.data.type.split(';')[0] !== 'text/csv') {
        toast.error(t('monitoring.export.failed'));
        return;
      }

      // Get filename from content-disposition header
      const contentDisposition = response.headers['content-disposition'];
      let filename = `monitoring-${type}-${Date.now()}.csv`;
      if (contentDisposition) {
        const filenameMatch = contentDisposition.match(
          /filename="?([^";\n]+)"?/,
        );
        if (filenameMatch) {
          filename = filenameMatch[1];
        }
      }

      // Create download link
      const url = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error(t('monitoring.export.failed'));
    } finally {
      setExporting(null);
    }
  };

  const exportOptions: {
    type: ExportType;
    label: string;
    icon: React.ReactNode;
  }[] = [
    {
      type: 'messages',
      label: t('monitoring.export.messages'),
      icon: <FileText className="w-4 h-4 mr-2" />,
    },
    {
      type: 'llm-calls',
      label: t('monitoring.export.llmCalls'),
      icon: <Database className="w-4 h-4 mr-2" />,
    },
    {
      type: 'embedding-calls',
      label: t('monitoring.export.embeddingCalls'),
      icon: <Layers className="w-4 h-4 mr-2" />,
    },
    {
      type: 'errors',
      label: t('monitoring.export.errors'),
      icon: <AlertCircle className="w-4 h-4 mr-2" />,
    },
    {
      type: 'sessions',
      label: t('monitoring.export.sessions'),
      icon: <Users className="w-4 h-4 mr-2" />,
    },
    {
      type: 'feedback',
      label: rating
        ? `${t('monitoring.export.feedback')} · ${t(rating === '1' ? 'monitoring.feedback.like' : 'monitoring.feedback.dislike')}`
        : t('monitoring.export.feedback'),
      icon: <ThumbsUp className="w-4 h-4 mr-2" />,
    },
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 gap-2"
          aria-label={t('monitoring.exportData')}
          title={t('monitoring.exportData')}
          disabled={exporting !== null}
        >
          {exporting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span className="@max-3xl/monitoring:hidden">
                {t('monitoring.export.exporting')}
              </span>
            </>
          ) : (
            <>
              <Download className="size-4" />
              <span className="@max-3xl/monitoring:hidden">
                {t('monitoring.exportData')}
              </span>
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>{t('monitoring.export.title')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {exportOptions.map((option) => (
          <DropdownMenuItem
            key={option.type}
            onClick={() => handleExport(option.type)}
            disabled={exporting !== null}
            className="cursor-pointer"
          >
            {option.icon}
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
