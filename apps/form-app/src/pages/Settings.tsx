import React, { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
import { MainLayout } from '../components/MainLayout';
import { SettingsNav } from '../components/settings/SettingsNav';
import { ProfileSettings } from '../components/settings/ProfileSettings';
import { MembersSettings } from '../components/settings/MembersSettings';
import { AccountsSettings } from '../components/settings/AccountsSettings';
import { BillingSettings } from '../components/settings/BillingSettings';
import { BrandKitSettings } from '../components/settings/brand-kit/BrandKitSettings';
import { NotFoundContent } from '../components/NotFoundContent';
import { useTranslation } from '../hooks/useTranslation';
import { availableAccountProviders, isBillingUiEnabled } from '../lib/edition';

const REDIRECT_MAP: Record<string, string> = {
  account: 'profile',
  team: 'members',
  subscription: 'billing',
};

const VALID_SECTIONS = new Set(['profile', 'members', 'brand', ...(availableAccountProviders().length > 0 ? ['accounts'] : []), ...(isBillingUiEnabled() ? ['billing'] : [])]);

const Settings: React.FC = () => {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation('settings');

  useEffect(() => {
    if (!section) {
      navigate('/settings/profile', { replace: true });
      return;
    }
    const redirect = REDIRECT_MAP[section];
    if (redirect) {
      navigate(`/settings/${redirect}`, { replace: true });
    }
  }, [section, navigate]);

  const resolvedSection = section
    ? (REDIRECT_MAP[section] ?? section)
    : 'profile';

  return (
    <MainLayout title={t('page.title')} subtitle={t('page.subtitle')}>
      <div className="flex flex-col sm:flex-row min-h-0 flex-1 -mx-4 sm:-mx-6">
        <SettingsNav />
        <div className="flex-1 overflow-y-auto py-1 px-4 sm:pl-0 sm:pr-6">
          {resolvedSection === 'profile' && <ProfileSettings />}
          {resolvedSection === 'members' && <MembersSettings />}
          {resolvedSection === 'brand' && <BrandKitSettings />}
          {resolvedSection === 'accounts' && VALID_SECTIONS.has('accounts') && <AccountsSettings />}
          {resolvedSection === 'billing' && VALID_SECTIONS.has('billing') && <BillingSettings />}
          {!VALID_SECTIONS.has(resolvedSection) && <NotFoundContent />}
        </div>
      </div>
    </MainLayout>
  );
};

export default Settings;
