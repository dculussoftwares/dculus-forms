import React from 'react';

const TONES = {
  info: { backgroundColor: 'var(--tf-faint)', border: '1px solid var(--tf-border-medium)', color: 'var(--tf-dark)' },
  warning: { backgroundColor: 'rgba(190,153,58,0.08)', border: '1px solid rgba(190,153,58,0.3)', color: '#7a5c0f' },
  error: { backgroundColor: 'var(--tf-error-bg)', border: '1px solid var(--tf-error-bg-md)', color: 'var(--tf-error)' },
};

export const Notice: React.FC<{
  tone?: keyof typeof TONES;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ tone = 'info', action, children }) => (
  <div
    role={tone === 'error' ? 'alert' : undefined}
    className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2.5 text-xs"
    style={TONES[tone]}
  >
    <div className="min-w-[12rem] flex-1 space-y-0.5 break-words">{children}</div>
    {action}
  </div>
);
