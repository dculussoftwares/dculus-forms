import React from 'react';
import { useFormTheme } from './tokens';

/**
 * The organisation's brand-kit logo, shown above the intro, the questions and
 * the thank-you screen. Renders nothing for forms without a logo, so their
 * markup is unchanged.
 */
export const BrandLogo: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { logoUrl } = useFormTheme();
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [logoUrl]);
  if (!logoUrl || failed) return null;
  return (
    <div className={`flex items-center mb-5 ${className}`.trimEnd()} data-testid="form-brand-logo">
      <img
        src={logoUrl}
        alt=""
        className="h-10 sm:h-12 w-auto max-w-[220px] object-contain"
        onError={() => setFailed(true)}
      />
    </div>
  );
};
