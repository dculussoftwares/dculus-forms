import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { isPageNameShown, type FormPage } from '@dculus/types';
import { useTranslation } from '../../hooks/useTranslation';
import { useFormBuilderStore } from '../../store/useFormBuilderStore';

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & { page: FormPage };

/** Eye button for a page name. A hidden name carries a short label, so no separate tag is needed. */
export const PageNameVisibilityToggle: React.FC<Props> = ({ page, ...props }) => {
  const { t } = useTranslation('pageBuilderTab');
  const updatePageShowName = useFormBuilderStore((state) => state.updatePageShowName);
  const shown = isPageNameShown(page);
  const automatic = !shown && !page.showPageNameChosen && page.showPageName !== false;
  const hint = t(shown ? 'formArea.hidePageName' : automatic ? 'formArea.autoHiddenHint' : 'formArea.showPageName');

  return (
    <button
      {...props}
      type="button"
      onClick={() => updatePageShowName(page.id, !shown)}
      aria-label={hint}
      title={hint}
      className="inline-flex shrink-0 items-center gap-1 rounded p-1 text-xs font-medium text-[#655d67] hover:bg-black/5 focus-visible:outline focus-visible:outline-2 dark:text-gray-400 dark:hover:bg-white/10"
    >
      {shown ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
      {!shown && <span data-testid="page-name-hidden-label">{t('formArea.hiddenLabel')}</span>}
    </button>
  );
};
