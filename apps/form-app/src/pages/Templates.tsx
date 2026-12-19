
import React from 'react';
import {
  Card,
  LoadingSpinner,
  Button
} from '@dculus/ui';
import { useQuery } from '@apollo/client/react';
import { GET_TEMPLATES } from '../graphql/templates';
import { UseTemplatePopover } from '../components/UseTemplatePopover';
import { useTranslation } from '../hooks/useTranslation';
import { getCdnEndpoint } from '../lib/config';
import { isUsableTemplate } from '../lib/templateQuality';

/**
 * Templates Page - displays available form templates for selection.
 */

const Templates: React.FC = () => {
  const { data, loading, error } = useQuery(GET_TEMPLATES);
  const cdnEndpoint = getCdnEndpoint();
  const { t, locale } = useTranslation('templates');
  const templates: any[] = (data?.templates ?? []).filter(isUsableTemplate);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100/50">
      {/* Content */}
      <div className="max-w-7xl mx-auto px-6 py-6">
        {loading && (
          <div className="flex items-center justify-center py-20">
            <LoadingSpinner aria-label={t('status.loadingAria')} />
          </div>
        )}
        
        {error && (
          <div className="text-center py-20">
            <div className="bg-[var(--tf-error-bg)] border border-[var(--tf-error-bg-lg)] rounded-lg p-6 max-w-md mx-auto">
              <div className="text-destructive font-medium mb-2">{t('status.errorTitle')}</div>
              <div className="text-destructive text-sm">{t('status.errorMessage')}</div>
            </div>
          </div>
        )}

        {!loading && !error && (
          <>
            {templates.length === 0 ? (
              <div className="text-center py-20">
                <div className="bg-background border border-[var(--tf-border-medium)] rounded-lg p-8 max-w-md mx-auto">
                  <div className="text-foreground font-medium mb-2">{t('status.emptyTitle')}</div>
                  <div className="text-muted-foreground text-sm">{t('status.emptyMessage')}</div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                {templates.map((template: any) => {
                  const backgroundImage = template.formSchema?.layout?.backgroundImageKey;
                  const backgroundImageUrl = backgroundImage && cdnEndpoint
                    ? `${cdnEndpoint}/${backgroundImage}`
                    : null;
                  const backgroundVideo = template.formSchema?.layout?.backgroundVideoKey;
                  const backgroundVideoUrl = backgroundVideo && cdnEndpoint
                    ? `${cdnEndpoint}/${backgroundVideo}`
                    : null;
                  return (
                    <Card
                      key={template.id}
                      data-testid="template-card"
                      className="group relative overflow-hidden border-0 shadow-sm hover:shadow-xl transition-all duration-300 hover:-translate-y-1 bg-white"
                    >
                      {/* Template Preview */}
                      <div className="relative overflow-hidden">
                        {backgroundVideoUrl ? (
                          <div className="h-48 relative overflow-hidden">
                            <video
                              src={backgroundVideoUrl}
                              muted
                              loop
                              autoPlay
                              playsInline
                              preload="metadata"
                              aria-hidden="true"
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />
                          </div>
                        ) : backgroundImageUrl ? (
                          <div
                            className="h-48 bg-cover bg-center transition-transform duration-300 group-hover:scale-105"
                            style={{ backgroundImage: `url(${backgroundImageUrl})` }}
                          >
                            <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />
                          </div>
                        ) : (
                          <div className="h-48 bg-gradient-to-br from-slate-100 via-slate-50 to-white flex items-center justify-center relative">
                            <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.1)_0%,transparent_50%)]" />
                            <div className="text-muted-foreground text-center">
                              <div className="w-12 h-12 mx-auto mb-3 rounded-lg bg-slate-200 flex items-center justify-center">
                                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                </svg>
                              </div>
                              <span className="text-sm font-medium">{t('card.fallbackLabel')}</span>
                            </div>
                          </div>
                        )}
                        
                        {/* Overlay on hover */}
                        <div className="absolute inset-0 bg-blue-600/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                        
                        {/* Use Template Button */}
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                          <UseTemplatePopover
                            templateId={template.id}
                            templateName={template.name}
                          >
                            <Button variant="secondary" className="px-6 py-2 font-medium shadow-lg hover:shadow-xl transition-shadow duration-200">
                              {t('card.useTemplate')}
                            </Button>
                          </UseTemplatePopover>
                        </div>
                      </div>

                      {/* Template Info */}
                      <div className="p-6">
                        <div className="flex items-start justify-between mb-3">
                          <h3 className="text-lg font-semibold text-primary group-hover:text-blue-600 transition-colors">
                            {template.name}
                          </h3>
                          {template.category && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800 shrink-0 ml-3">
                              {template.category}
                            </span>
                          )}
                        </div>
                        
                        <p className="text-foreground text-sm mb-4 leading-relaxed" style={{
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden'
                        }}>
                          {template.description || t('card.fallbackDescription')}
                        </p>
                        
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <div className="flex items-center">
                            <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            {template.createdAt && !isNaN(new Date(template.createdAt).getTime())
                              ? new Date(template.createdAt).toLocaleDateString(locale, { 
                                  month: 'short', 
                                  day: 'numeric',
                                  year: 'numeric'
                                })
                              : t('card.recentlyCreated')
                            }
                          </div>
                          <div className="flex items-center text-primary">
                            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            {t('card.ready')}
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default Templates;
