/**
 * Field Analytics Viewer Component
 *
 * Main orchestrator for field analytics functionality.
 * Manages view state, URL parameters, and coordinates between grid and detail views.
 */

import React, { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { Card, CardContent, Button } from '@dculus/ui';
import { useFieldAnalyticsManager } from '@/hooks/useFieldAnalytics.ts';
import { usePerformanceMonitor, useMemoryTracker } from '@/hooks/usePerformanceMonitor.ts';
import { useTranslation } from '../../../hooks/useTranslation';
import {
  RefreshCw,
  BarChart3,
  TrendingUp,
  Users,
  Eye,
  ListChecks,
  ArrowLeft,
} from 'lucide-react';
import { StatTile } from './shared';
import { FieldSelectionGrid } from './FieldSelectionGrid';
import { FieldAnalyticsPanel } from './FieldAnalyticsPanel';

interface FieldAnalyticsViewerProps {
  formId: string;
  initialSelectedFieldId?: string | null;
}

// Main Component
export const FieldAnalyticsViewer: React.FC<FieldAnalyticsViewerProps> = ({
  formId,
  initialSelectedFieldId,
}) => {
  const { t } = useTranslation('fieldAnalyticsViewer');
  const [searchParams, setSearchParams] = useSearchParams();
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  // Get selected field from URL parameters
  const selectedFieldIdFromUrl = searchParams.get('field') || null;

  // Determine view based on whether a field is selected
  const view = selectedFieldIdFromUrl ? 'analytics' : 'grid';

  const {
    allFields,
    allFieldsLoading,
    allFieldsError,
    totalResponses,
    selectedFieldId,
    selectedField,
    selectedFieldLoading,
    selectedFieldError,
    selectField,
    clearSelection,
    refreshAll,
    loading
  } = useFieldAnalyticsManager(formId);

  // Field URL helpers - convert between fieldId and URL-friendly parameter
  const getFieldUrlParam = (fieldId: string) => {
    const fieldIndex = allFields.findIndex(field => field.fieldId === fieldId);
    return fieldIndex >= 0 ? `field-${fieldIndex + 1}` : fieldId;
  };

  const getFieldIdFromUrlParam = (urlParam: string) => {
    if (urlParam.startsWith('field-')) {
      const fieldNumber = parseInt(urlParam.replace('field-', ''));
      if (!isNaN(fieldNumber) && fieldNumber > 0 && fieldNumber <= allFields.length) {
        return allFields[fieldNumber - 1]?.fieldId || null;
      }
    }
    // Fallback: try to find exact match (for backward compatibility)
    return allFields.find(field => field.fieldId === urlParam)?.fieldId || null;
  };

  // Initialize URL parameter if initialSelectedFieldId is provided
  useEffect(() => {
    if (initialSelectedFieldId && !selectedFieldIdFromUrl) {
      const newSearchParams = new URLSearchParams(searchParams);
      newSearchParams.set('field', getFieldUrlParam(initialSelectedFieldId));
      setSearchParams(newSearchParams);
    }
  }, [initialSelectedFieldId, selectedFieldIdFromUrl, searchParams, setSearchParams, allFields]);

  // Sync URL field selection with the analytics manager
  useEffect(() => {
    const actualFieldId = getFieldIdFromUrlParam(selectedFieldIdFromUrl || '');
    if (actualFieldId && actualFieldId !== selectedFieldId) {
      selectField(actualFieldId);
    } else if (!selectedFieldIdFromUrl && selectedFieldId) {
      clearSelection();
    }
  }, [selectedFieldIdFromUrl, selectedFieldId, selectField, clearSelection, allFields]);

  // Performance monitoring (only in development and limited logging)
  const { markLoadComplete } = usePerformanceMonitor({
    componentName: 'FieldAnalyticsViewer',
    enableLogging: false, // Disable verbose logging
  });

  useMemoryTracker('FieldAnalyticsViewer');

  // Mark load complete when data is ready
  useEffect(() => {
    if (!loading && allFields.length > 0) {
      markLoadComplete();
    }
  }, [loading, allFields.length, markLoadComplete]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      refreshAll();
      // Give a minimum delay to show the spinning animation
      await new Promise(resolve => setTimeout(resolve, 500));
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleFieldSelect = (fieldId: string) => {
    const newSearchParams = new URLSearchParams(searchParams);
    newSearchParams.set('field', getFieldUrlParam(fieldId));
    setSearchParams(newSearchParams);
    // The selectField will be triggered by the useEffect hook
  };

  const handleBackToGrid = () => {
    const newSearchParams = new URLSearchParams(searchParams);
    newSearchParams.delete('field');
    setSearchParams(newSearchParams);
    // The clearSelection will be triggered by the useEffect hook
  };

  // Field navigation helpers
  const getCurrentFieldIndex = () => {
    const actualFieldId = getFieldIdFromUrlParam(selectedFieldIdFromUrl || '');
    if (!actualFieldId || !allFields.length) return -1;
    return allFields.findIndex(field => field.fieldId === actualFieldId);
  };

  const handlePrevField = () => {
    const currentIndex = getCurrentFieldIndex();
    if (currentIndex > 0) {
      const prevField = allFields[currentIndex - 1];
      handleFieldSelect(prevField.fieldId);
    }
  };

  const handleNextField = () => {
    const currentIndex = getCurrentFieldIndex();
    if (currentIndex < allFields.length - 1) {
      const nextField = allFields[currentIndex + 1];
      handleFieldSelect(nextField.fieldId);
    }
  };


  const avgRate = allFields.length
    ? Math.round(allFields.reduce((sum, f) => sum + (Number.isFinite(f.responseRate) ? f.responseRate : 0), 0) / allFields.length)
    : 0;
  const mostAnswered = allFields.length
    ? allFields.reduce((a, b) => (b.responseRate > a.responseRate ? b : a))
    : null;
  const leastAnswered = allFields.length > 1
    ? allFields.reduce((a, b) => (b.responseRate < a.responseRate ? b : a))
    : null;
  const currentFieldId = getFieldIdFromUrlParam(selectedFieldIdFromUrl || '');
  const currentField =
    selectedField && selectedField.fieldId === currentFieldId
      ? selectedField
      : allFields.find((f) => f.fieldId === currentFieldId) ?? null;

  if (allFieldsLoading) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">{t('header.title')}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t('header.loading')}</p>
        </div>

        {/* Indeterminate loading bar using design system tokens */}
        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07]">
          <div className="absolute inset-y-0 left-0 w-2/5 bg-primary rounded-full animate-indeterminate" />
        </div>
      </div>
    );
  }

  if (allFieldsError) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <div className="text-destructive mb-4">
            <BarChart3 className="h-12 w-12 mx-auto" />
          </div>
          <h3 className="text-lg font-medium text-primary mb-2">{t('error.loadingTitle')}</h3>
          <p className="text-foreground mb-4">
            {allFieldsError.message || t('errors.loadingAnalytics')}
          </p>
          <Button onClick={refreshAll} variant="outline">
            <RefreshCw className="h-4 w-4 mr-2" />
            {t('error.tryAgain')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex-1 min-w-0">
          {view === 'analytics' && (
            <Button
              onClick={handleBackToGrid}
              variant="ghost"
              size="sm"
              className="mb-4 text-foreground hover:text-primary p-0 h-auto font-normal"
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              {t('detail.backToQuestions')}
            </Button>
          )}
          <h1 className="text-2xl font-bold text-primary">
            {view === 'grid' ? t('titles.fieldAnalytics') : t('titles.fieldInsights')}
          </h1>
          {view === 'grid' && (
            <p className="text-foreground mt-1">
              {t('description.analyzePerformance', { values: { count: totalResponses } })}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={handleRefresh}
            variant="outline"
            size="sm"
            disabled={allFieldsLoading || selectedFieldLoading || isRefreshing}
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${(allFieldsLoading || selectedFieldLoading || isRefreshing) ? 'animate-spin' : ''}`} />
            {t('buttons.refresh')}
          </Button>

        </div>
      </div>

      {/* Content */}
      {view === 'grid' ? (
        <>
          {/* Overview strip */}
          {allFields.length > 0 && (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3" role="group" aria-label={t('titles.fieldAnalytics')}>
              <StatTile
                label={t('overview.answeredResponses')}
                value={totalResponses.toLocaleString()}
                icon={<Eye className="h-4 w-4" />}
              />
              <StatTile
                label={t('overview.questions')}
                value={allFields.length}
                hint={t('overview.answeredHint', { values: { answered: allFields.filter((f) => f.totalResponses > 0).length } })}
                icon={<ListChecks className="h-4 w-4" />}
              />
              <StatTile
                label={t('overview.avgResponseRate')}
                value={`${avgRate}%`}
                icon={<Users className="h-4 w-4" />}
              />
              {mostAnswered && (
                <StatTile
                  label={t('overview.mostAnswered')}
                  value={`${Math.round(mostAnswered.responseRate)}%`}
                  hint={mostAnswered.fieldLabel || mostAnswered.fieldId}
                  icon={<TrendingUp className="h-4 w-4" />}
                />
              )}
              {leastAnswered && (
                <StatTile
                  label={t('overview.leastAnswered')}
                  value={`${Math.round(leastAnswered.responseRate)}%`}
                  hint={leastAnswered.fieldLabel || leastAnswered.fieldId}
                  icon={<BarChart3 className="h-4 w-4" />}
                />
              )}
            </div>
          )}

          {/* Field Selection Grid */}
          <FieldSelectionGrid
            fields={allFields}
            selectedFieldId={selectedFieldIdFromUrl}
            onFieldSelect={handleFieldSelect}
            totalFormResponses={totalResponses}
            t={t}
          />
        </>
      ) : currentField ? (
        <FieldAnalyticsPanel
          field={currentField}
          totalFormResponses={totalResponses}
          loading={selectedFieldLoading && currentField === selectedField}
          t={t}
          position={{ current: getCurrentFieldIndex() + 1, total: allFields.length }}
          onPrev={handlePrevField}
          onNext={handleNextField}
        />
      ) : (
        <div className="text-center py-8 text-muted-foreground">
          {t('loading.fieldAnalytics')}
        </div>
      )}

      {/* Error handling for selected field */}
      {selectedFieldError && (
        <Card>
          <CardContent className="p-8 text-center">
            <div className="text-destructive mb-4">
              <BarChart3 className="h-12 w-12 mx-auto" />
            </div>
            <h3 className="text-lg font-medium text-primary mb-2">{t('error.loadingData')}</h3>
            <p className="text-foreground mb-4">
              {selectedFieldError.message || t('errors.loadingFieldAnalytics')}
            </p>
            <Button onClick={refreshAll} variant="outline">
              <RefreshCw className="h-4 w-4 mr-2" />
              {t('error.tryAgain')}
            </Button>
          </CardContent>
        </Card>
      )}

    </div>
  );
};
