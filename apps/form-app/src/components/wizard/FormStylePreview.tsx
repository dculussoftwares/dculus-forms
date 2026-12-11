import React from 'react';
import type { WizardFormStyle } from './FormStylePicker';

/** Tiny wireframes of the two answering styles. Decorative: the tile label carries the meaning. */
export const FormStylePreview: React.FC<{ style: WizardFormStyle }> = ({ style }) => (
  <svg viewBox="0 0 160 88" className="h-24 w-full" fill="currentColor" aria-hidden="true" focusable="false">
    <rect x="1" y="1" width="158" height="86" rx="7" fill="none" stroke="currentColor" strokeOpacity="0.25" />
    {style === 'cards' ? (
      // One question filling the screen, with a progress bar
      <>
        <rect x="8" y="8" width="144" height="3" rx="1.5" opacity="0.15" />
        <rect x="8" y="8" width="56" height="3" rx="1.5" opacity="0.7" />
        <rect x="36" y="24" width="88" height="6" rx="3" opacity="0.7" />
        <rect x="36" y="38" width="88" height="9" rx="3" opacity="0.2" />
        <rect x="36" y="50" width="88" height="9" rx="3" opacity="0.2" />
        <rect x="36" y="66" width="30" height="10" rx="3" opacity="0.7" />
      </>
    ) : (
      // A page holding several questions
      <>
        {[10, 30, 50].map((y) => (
          <React.Fragment key={y}>
            <rect x="24" y={y} width="48" height="4" rx="2" opacity="0.5" />
            <rect x="24" y={y + 7} width="112" height="9" rx="3" opacity="0.2" />
          </React.Fragment>
        ))}
        <rect x="24" y="71" width="30" height="9" rx="3" opacity="0.7" />
      </>
    )}
  </svg>
);
