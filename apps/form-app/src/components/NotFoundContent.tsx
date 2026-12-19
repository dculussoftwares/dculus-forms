import { useNavigate } from 'react-router';
import { Compass } from 'lucide-react';
import { Button, EmptyState } from '@dculus/ui';
import { useTranslation } from '../hooks/useTranslation';

/** "Page not found" body, shared by the app-wide 404 and unknown sub-pages (e.g. Settings). */
export function NotFoundContent() {
  const navigate = useNavigate();
  const { t } = useTranslation('notFound');
  return (
    <div data-testid="not-found">
      <EmptyState
        icon={<Compass className="w-6 h-6 text-muted-foreground" />}
        title={t('title')}
        description={t('description')}
        action={<Button onClick={() => navigate('/dashboard')}>{t('back')}</Button>}
      />
    </div>
  );
}
