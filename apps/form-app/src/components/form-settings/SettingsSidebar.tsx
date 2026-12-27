import React from 'react';
import { Globe, Shield, Mail, Lock, GraduationCap, ShieldCheck } from 'lucide-react';
import { Button } from '@dculus/ui';
import { useTranslation } from '../../hooks/useTranslation';
import { isBotProtectionAvailable } from '../../lib/edition';

interface SidebarItem {
  id: string;
  label: string;
  icon: React.ElementType;
}

interface SettingsSidebarProps {
  selectedSection: string;
  onSectionChange: (section: string) => void;
}

const SettingsSidebar: React.FC<SettingsSidebarProps> = ({
  selectedSection,
  onSectionChange,
}) => {
  const { t } = useTranslation('formSettings');

  const sections: { title: string; items: SidebarItem[] }[] = [
    {
      title: t('sidebar.sections.general'),
      items: [
        { id: 'general', label: t('sidebar.settings.general'), icon: Globe },
        { id: 'submission-limits', label: t('sidebar.settings.submissionLimits'), icon: Shield },
        { id: 'response-copy', label: t('sidebar.settings.responseCopy'), icon: Mail },
        { id: 'access-control', label: t('sidebar.settings.accessControl'), icon: Lock },
        { id: 'quiz', label: t('sidebar.settings.quiz'), icon: GraduationCap },
        ...(isBotProtectionAvailable()
          ? [{ id: 'security', label: t('sidebar.settings.security'), icon: ShieldCheck }]
          : []),
      ],
    },
  ];

  return (
    <nav className="space-y-6">
      {sections.map(({ title, items }) => (
        <div key={title}>
          {/* Section label — Typeform "Account" style */}
          <p className="text-xs font-semibold uppercase tracking-wide mb-1.5 text-muted-foreground">
            {title}
          </p>
          <div className="space-y-0.5">
            {items.map(({ id, label, icon: Icon }) => {
              const isActive = selectedSection === id;
              return (
                <Button
                  key={id}
                  variant="ghost"
                  onClick={() => onSectionChange(id)}
                  data-testid={`settings-section-${id}`}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-left transition-colors h-auto justify-start"
                  style={{
                    backgroundColor: isActive ? 'var(--tf-tab-bg)' : 'transparent',
                    color: isActive ? 'var(--tf-dark)' : 'var(--tf-muted)',
                  }}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {label}
                </Button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
};

export default SettingsSidebar;
