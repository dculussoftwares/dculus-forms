import React from 'react';
import { Button, Label, Switch } from '@dculus/ui';
import { ShieldCheck, Save } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';

interface BotProtectionSettingsProps {
  enabled: boolean;
  isSaving: boolean;
  onUpdate: (enabled: boolean) => void;
  onSave: () => void;
}

const BotProtectionSettings: React.FC<BotProtectionSettingsProps> = ({ enabled, isSaving, onUpdate, onSave }) => {
  const { t } = useTranslation('botProtectionSettings');

  return (
    <div className="space-y-6" data-testid="bot-protection-settings">
      <div>
        <h2 className="text-lg font-semibold text-primary">{t('title')}</h2>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>

      <div
        className="rounded-xl bg-white dark:bg-card"
        style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}
      >
        <div className="flex items-center gap-3 p-4">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--tf-icon-teal)' }}
          >
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--tf-dark)' }} />
          </div>
          <div className="flex-1 min-w-0">
            <Label htmlFor="bot-protection" className="text-sm font-medium text-primary cursor-pointer">
              {t('toggle.title')}
            </Label>
            <p className="text-sm text-muted-foreground">{t('toggle.description')}</p>
          </div>
          <Switch
            id="bot-protection"
            data-testid="bot-protection-checkbox"
            checked={enabled}
            disabled={isSaving}
            onCheckedChange={onUpdate}
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t('note')}</p>

      <div>
        <Button onClick={onSave} disabled={isSaving} data-testid="save-bot-protection-button">
          <Save className="mr-2 h-4 w-4" />
          {isSaving ? t('saving') : t('save')}
        </Button>
      </div>
    </div>
  );
};

export default BotProtectionSettings;
