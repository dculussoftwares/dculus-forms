import React from 'react';
import { useSearchParams } from 'react-router';
import SettingsSidebar from './SettingsSidebar';
import GeneralSettings from './GeneralSettings';
import SubmissionLimitsSettings from './SubmissionLimitsSettings';
import ResponseCopySettings from './ResponseCopySettings';
import AccessControlSettings from './AccessControlSettings';
import QuizSettings from './QuizSettings';
import BotProtectionSettings from './BotProtectionSettings';
import { isBotProtectionAvailable } from '../../lib/edition';
import {
  isBotProtectionEnabled,
  isSaveProgressEnabled,
  requiresRespondentIdentity,
  type BotProtectionSettings as BotProtectionSettingsType,
  type QuizSettings as QuizSettingsType,
} from '@dculus/types';
import type { RespondentOptions } from '../../hooks/useFormSettings';

interface FormSettingsContainerProps {
  form: any;
  settings: any;
  isSaving: boolean;
  errors: { [key: string]: string };
  currentResponseCount?: number;
  onSaveGeneralSettings: () => void;
  onRegenerateShortUrl: () => void;
  onUpdateSubmissionLimits: (limits: any) => void;
  onSaveSubmissionLimits: () => void;
  onUpdateResponseCopySetting: (key: string, value: any) => void;
  onSaveResponseCopySettings: () => void;
  onUpdateAccessControl: (accessControl: any) => void;
  onSaveAccessControlSettings: () => void;
  onUpdateCollectRespondentEmail: (collectRespondentEmail: boolean) => void;
  onUpdateRespondentOptions: (patch: RespondentOptions) => void;
  onUpdateQuizSettings: (quiz: QuizSettingsType) => void;
  onSaveQuizSettings: () => void;
  isQuizDirty?: boolean;
  onUpdateBotProtection: (botProtection: BotProtectionSettingsType) => void;
  onSaveBotProtection: () => void;
}

const FormSettingsContainer: React.FC<FormSettingsContainerProps> = ({
  form, settings, isSaving, errors, currentResponseCount = 0,
  onSaveGeneralSettings, onRegenerateShortUrl,
  onUpdateSubmissionLimits, onSaveSubmissionLimits,
  onUpdateResponseCopySetting, onSaveResponseCopySettings,
  onUpdateAccessControl, onSaveAccessControlSettings, onUpdateCollectRespondentEmail, onUpdateRespondentOptions,
  onUpdateQuizSettings, onSaveQuizSettings, isQuizDirty = true,
  onUpdateBotProtection, onSaveBotProtection,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSection = searchParams.get('section') || 'general';
  // Without Turnstile keys the setting is hidden, unless it is still on: the owner must be able to turn it off
  const showSecurity = isBotProtectionAvailable() || isBotProtectionEnabled(form?.settings);
  const selectedSection =
    requestedSection === 'security' && !showSecurity ? 'general' : requestedSection;
  const handleSectionChange = (section: string) => setSearchParams({ section });

  const renderCurrentSection = () => {
    switch (selectedSection) {
      case 'general':
        return (
          <GeneralSettings
            form={form} errors={errors} isSaving={isSaving}
            onSave={onSaveGeneralSettings} onRegenerateShortUrl={onRegenerateShortUrl}
          />
        );
      case 'submission-limits':
        return (
          <SubmissionLimitsSettings
            settings={settings.submissionLimits || {}} isSaving={isSaving}
            currentResponseCount={currentResponseCount}
            onUpdateMaxResponses={(enabled, limit) => onUpdateSubmissionLimits({ ...settings.submissionLimits, maxResponses: enabled ? { enabled, limit } : { enabled: false } })}
            onUpdateTimeWindow={(enabled, startDate, endDate) => onUpdateSubmissionLimits({ ...settings.submissionLimits, timeWindow: enabled ? { enabled, startDate, endDate } : { enabled: false } })}
            onSave={onSaveSubmissionLimits}
          />
        );
      case 'response-copy':
        return (
          <ResponseCopySettings
            form={form} settings={settings.responseCopy} isSaving={isSaving}
            onUpdateSetting={onUpdateResponseCopySetting}
            onSave={onSaveResponseCopySettings}
          />
        );
      case 'access-control':
        return (
          <AccessControlSettings
            settings={settings.accessControl || {}} collectRespondentEmail={!!settings.collectRespondentEmail} isSaving={isSaving}
            onUpdate={onUpdateAccessControl}
            onUpdateCollectRespondentEmail={onUpdateCollectRespondentEmail}
            respondentOptions={{
              saveProgress: isSaveProgressEnabled(settings),
              oneResponsePerRespondent: !!settings.oneResponsePerRespondent,
              allowRespondentEdit: !!settings.allowRespondentEdit,
            }}
            isQuiz={!!settings.quiz?.enabled}
            onUpdateRespondentOptions={onUpdateRespondentOptions}
            onSave={onSaveAccessControlSettings}
          />
        );
      case 'quiz':
        return (
          <QuizSettings
            settings={settings.quiz} isSaving={isSaving}
            onUpdate={onUpdateQuizSettings}
            onSave={onSaveQuizSettings}
            formId={form?.id}
            isDirty={isQuizDirty}
            requiresIdentity={requiresRespondentIdentity(settings.accessControl, settings.collectRespondentEmail)}
          />
        );
      case 'security':
        return (
          <BotProtectionSettings
            enabled={isBotProtectionEnabled(settings)} isSaving={isSaving}
            onUpdate={(enabled) => onUpdateBotProtection({ enabled })}
            onSave={onSaveBotProtection}
          />
        );
      default:
        // Unknown section — fall back to general settings rather than a placeholder
        return (
          <GeneralSettings
            form={form} errors={errors} isSaving={isSaving}
            onSave={onSaveGeneralSettings} onRegenerateShortUrl={onRegenerateShortUrl}
          />
        );
    }
  };

  return (
    /* Typeform two-column layout: left nav + right content */
    <div className="flex min-h-[600px] rounded-xl overflow-hidden bg-white" style={{ border: '1px solid var(--tf-border-medium)', boxShadow: '0 1px 4px var(--tf-overlay)' }}>
      {/* Left sidebar — Typeform settings nav */}
      <div className="w-56 shrink-0 p-5 overflow-y-auto" style={{ borderRight: '1px solid var(--tf-border-medium)', backgroundColor: '#faf9fb' }}>
        <SettingsSidebar showSecurity={showSecurity} selectedSection={selectedSection} onSectionChange={handleSectionChange} />
      </div>

      {/* Right content */}
      <div className="flex-1 overflow-y-auto p-6">
        {renderCurrentSection()}
      </div>
    </div>
  );
};

export default FormSettingsContainer;
