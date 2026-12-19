import React from 'react';
import { useFormTheme } from './tokens';

/**
 * The organisation's brand-kit logo, shown above the intro, the questions and
 * the thank-you screen. Renders nothing for forms without a logo, so their
 * markup is unchanged.
 */
export const BrandLogo: React.FC<{
  className?: string;
  /** The logo sits on a dark picture or scrim: it gets a light backing so a dark logo stays visible. */
  onDark?: boolean;
}> = ({ className = '', onDark = false }) => {
  const { logoUrl } = useFormTheme();
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [logoUrl]);
  if (!logoUrl || failed) return null;
  return (
    <div className={`flex items-center mb-5 ${className}`.trimEnd()} data-testid="form-brand-logo">
      <img
        src={logoUrl}
        alt=""
        className={`h-10 sm:h-12 w-auto max-w-[min(220px,100%)] object-contain ${
          onDark ? 'rounded-lg bg-white/90 p-2 box-content' : ''
        }`.trimEnd()}
        onError={() => setFailed(true)}
      />
    </div>
  );
};
