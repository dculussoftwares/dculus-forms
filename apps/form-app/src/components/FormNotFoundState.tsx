import { useNavigate } from 'react-router';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { Button, EmptyState } from '@dculus/ui';
import { useTranslation } from '../hooks/useTranslation';

/**
 * "Form not found" body shared by every form-scoped page (analytics, settings,
 * responses, automations, ...). Always offers a way back to the dashboard.
 */
export function FormNotFoundState() {
  const navigate = useNavigate();
  const { t } = useTranslation('notFound');
  return (
    <div data-testid="form-not-found">
      <EmptyState
        variant="error"
        icon={<AlertCircle className="h-6 w-6 text-destructive" />}
        title={t('formTitle')}
        description={t('formDescription')}
        action={
          <Button variant="outline" onClick={() => navigate('/dashboard')}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('formBack')}
          </Button>
        }
      />
    </div>
  );
}
