import React, { useId, useState } from 'react';
import { Table2, BarChart3 } from 'lucide-react';
import { useTranslation } from '../../../../hooks/useTranslation';

interface DataTableToggleProps {
  /** The chart shown by default. */
  children: React.ReactNode;
  columns: string[];
  rows: Array<Array<string | number>>;
  /** Accessible table caption (also shown to screen readers only). */
  caption: string;
}

/** Wraps a chart with an accessible "View as table" toggle that swaps it for the underlying numbers. */
export const DataTableToggle: React.FC<DataTableToggleProps> = ({ children, columns, rows, caption }) => {
  const { t } = useTranslation('fieldAnalyticsViewer');
  const [asTable, setAsTable] = useState(false);
  const regionId = useId();

  return (
    <div>
      <div id={regionId}>
        {asTable ? (
          <div className="max-h-80 overflow-auto rounded-lg border border-[var(--tf-border-medium)]">
            <table className="w-full text-sm">
              <caption className="sr-only">{caption}</caption>
              <thead className="bg-[var(--tf-faint)] text-left">
                <tr>
                  {columns.map((c) => (
                    <th key={c} scope="col" className="px-3 py-2 font-medium text-foreground">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i} className="border-t border-[var(--tf-border-medium)]">
                    {row.map((cell, j) => (
                      <td key={j} className="px-3 py-1.5 tabular-nums text-foreground">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          aria-pressed={asTable}
          aria-controls={regionId}
          onClick={() => setAsTable((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-foreground hover:bg-[var(--tf-faint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          {asTable ? <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" /> : <Table2 className="h-3.5 w-3.5" aria-hidden="true" />}
          {asTable ? t('shared.viewAsChart') : t('shared.viewAsTable')}
        </button>
      </div>
    </div>
  );
};
