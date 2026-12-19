import { MainLayout } from '../components/MainLayout';
import { NotFoundContent } from '../components/NotFoundContent';
import { useTranslation } from '../hooks/useTranslation';

/** Shown for any address the app does not know, instead of silently rendering the dashboard. */
export default function NotFound() {
  const { t } = useTranslation('notFound');
  return (
    <MainLayout title={t('title')} breadcrumbs={[{ label: t('breadcrumb'), isActive: true }]}>
      <NotFoundContent />
    </MainLayout>
  );
}
