import React from 'react';
import { useQuery } from '@apollo/client/react';
import { Link } from 'react-router';
import { AlertCircle, FileText } from 'lucide-react';
import { ADMIN_RECENT_FORMS_QUERY } from '../graphql/organizations';
import { useTranslation } from '../hooks/useTranslation';

interface RecentForm {
  id: string;
  title: string;
  shortUrl: string;
  isPublished: boolean;
  createdAt: string;
  organizationId: string;
  organizationName: string;
  createdByName: string | null;
  createdByEmail: string | null;
  responseCount: number;
}

interface RecentFormsCardProps {
  /** Only show forms of this organization; omit for platform-wide. */
  organizationId?: string;
  limit?: number;
}

const ROW_CLASS = 'flex items-center justify-between gap-3 px-2 py-1.5 rounded-lg';

/**
 * Most recently created forms. Platform-wide rows show and link to their
 * organization; org-scoped rows (on the org's own page) show the creator only.
 */
export const RecentFormsCard: React.FC<RecentFormsCardProps> = ({ organizationId, limit = 10 }) => {
  const { t, locale } = useTranslation('dashboard');
  const { data, loading, error } = useQuery(ADMIN_RECENT_FORMS_QUERY, {
    variables: { limit, organizationId },
  });

  const forms: RecentForm[] = data?.adminRecentForms ?? [];
  const scoped = Boolean(organizationId);
  const formatCreatedAt = (iso: string) =>
    new Date(iso).toLocaleString(locale === 'ta' ? 'ta-IN' : 'en-US', {
      month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
    });

  const renderRowContent = (form: RecentForm) => {
    const creator = form.createdByName || form.createdByEmail;
    const subtitle = scoped
      ? creator && `${t('recentActivity.by')} ${creator}`
      : `${form.organizationName}${creator ? ` · ${t('recentActivity.by')} ${creator}` : ''}`;
    return (
      <>
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: '#fbe19d' }}>
            <FileText className="h-3 w-3" style={{ color: '#8b6a18' }} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-primary truncate" title={form.title}>{form.title}</p>
            {subtitle && <p className="text-[11px] text-muted-foreground truncate">{subtitle}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className="px-1.5 py-0.5 rounded text-[11px] font-medium"
            style={form.isPublished
              ? { backgroundColor: 'var(--tf-green-bg)', color: 'var(--tf-green)' }
              : { backgroundColor: 'var(--tf-faint)', color: 'var(--tf-text)' }}
          >
            {form.isPublished ? t('recentActivity.published') : t('recentActivity.draft')}
          </span>
          <span className="text-[11px] text-muted-foreground hidden sm:inline">
            {form.responseCount} {t('recentActivity.responses')}
          </span>
          <span className="text-[11px] text-muted-foreground whitespace-nowrap">{formatCreatedAt(form.createdAt)}</span>
        </div>
      </>
    );
  };

  return (
    <div className="rounded-xl bg-white p-5" style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}>
      <h3 className="text-sm font-semibold mb-4 text-primary">{t('recentActivity.recentForms')}</h3>
      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className="animate-pulse rounded-xl h-10" style={{ backgroundColor: 'var(--tf-faint)' }} />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-6">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ backgroundColor: 'var(--tf-error-bg)' }}>
            <AlertCircle className="h-5 w-5" style={{ color: 'var(--tf-error)' }} />
          </div>
          <p className="text-xs font-medium text-muted-foreground">{t('recentActivity.formsLoadError')}</p>
        </div>
      ) : forms.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-6">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ backgroundColor: 'var(--tf-faint)' }}>
            <FileText className="h-5 w-5 text-[var(--tf-icon-gray)]" />
          </div>
          <p className="text-xs font-medium text-muted-foreground">{t('recentActivity.noForms')}</p>
        </div>
      ) : (
        <div className="space-y-1">
          {forms.map((form) => scoped ? (
            <div key={form.id} className={ROW_CLASS}>{renderRowContent(form)}</div>
          ) : (
            <Link
              key={form.id}
              to={`/organizations/${form.organizationId}`}
              className={`${ROW_CLASS} hover:bg-[var(--tf-tab-bg-faint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors`}
            >
              {renderRowContent(form)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export default RecentFormsCard;
