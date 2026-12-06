import { useParams, useSearchParams } from 'react-router';
import { liveResultsLabels as L } from '../locales/liveResults';
import { useLiveResults, useNoindexTitle } from '../hooks/useLiveResults';

type Question = NonNullable<
  ReturnType<typeof useLiveResults>['results']
>['questions'][number];

const clampPercent = (value: number) =>
  Math.min(100, Math.max(0, Math.round(value)));

const SEGMENT_COLORS = [
  'bg-indigo-600',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-sky-500',
  'bg-violet-500',
  'bg-slate-500',
];
const segmentColor = (index: number) =>
  SEGMENT_COLORS[index % SEGMENT_COLORS.length];

/** Matrix question: one stacked bar per row, one segment per column, plus a shared legend. */
function MatrixBody({
  rows,
  dark,
}: {
  rows: NonNullable<Question['rows']>;
  dark: boolean;
}) {
  const muted = dark ? 'text-slate-400' : 'text-slate-500';
  const legend = rows[0]?.options ?? [];
  return (
    <>
      <ul
        aria-label={L.legendLabel}
        className={`mb-5 flex flex-wrap gap-x-4 gap-y-1 text-sm md:text-lg ${muted}`}
      >
        {legend.map((column, index) => (
          <li key={column.label} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-3 w-3 rounded-sm ${segmentColor(index)}`}
            />
            {column.label}
          </li>
        ))}
      </ul>
      <ul className="space-y-5">
        {rows.map((row) => (
          <li key={row.label} data-testid="live-matrix-row">
            <p className="mb-2 min-w-0 break-words text-base md:text-2xl font-medium">
              {row.label}
            </p>
            <div
              role="img"
              aria-label={row.options
                .map((o) =>
                  L.optionSummary(o.label, o.count, clampPercent(o.percent))
                )
                .join(', ')}
              className={`flex h-4 md:h-5 w-full overflow-hidden rounded-full ${dark ? 'bg-slate-800' : 'bg-slate-100'}`}
            >
              {row.options.map((option, index) => (
                <div
                  key={option.label}
                  data-testid="live-bar"
                  className={`h-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${segmentColor(index)}`}
                  style={{
                    width: `${Math.min(100, Math.max(0, option.percent))}%`,
                  }}
                />
              ))}
            </div>
            <ul
              className={`mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-sm md:text-lg tabular-nums ${muted}`}
            >
              {row.options.map((option) => (
                <li key={option.label}>
                  {option.label}: {clampPercent(option.percent)}% (
                  {option.count})
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}

function QuestionCard({
  question,
  dark,
}: {
  question: Question;
  dark: boolean;
}) {
  return (
    <section
      aria-labelledby={`q-${question.fieldId}`}
      className={`rounded-2xl border p-6 md:p-8 ${dark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white shadow-sm'}`}
    >
      <h2
        id={`q-${question.fieldId}`}
        title={question.label}
        className="line-clamp-2 break-words text-xl md:text-2xl lg:text-3xl font-semibold leading-snug mb-6"
      >
        {question.label}
      </h2>
      {question.rows && question.rows.length > 0 ? (
        <MatrixBody rows={question.rows} dark={dark} />
      ) : (
        <ul className="space-y-5">
          {question.options.map((option) => {
            const percent = clampPercent(option.percent);
            return (
              <li key={option.label} data-testid="live-option">
                <div className="flex items-baseline justify-between gap-4 mb-2 text-lg md:text-2xl">
                  <span className="min-w-0 break-words">{option.label}</span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {percent}%
                    <span
                      className={`ml-2 text-base md:text-lg font-normal ${dark ? 'text-slate-400' : 'text-slate-500'}`}
                    >
                      ({option.count})
                    </span>
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className={`h-4 md:h-5 w-full overflow-hidden rounded-full ${dark ? 'bg-slate-800' : 'bg-slate-100'}`}
                >
                  <div
                    data-testid="live-bar"
                    className={`h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${dark ? 'bg-emerald-400' : 'bg-indigo-600'}`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Public, read-only live tally of a form's choice questions, opened from a
 * share link (/live/:token). No sign-in, no respondent data: only counts.
 */
export default function LiveResults() {
  const { token = '' } = useParams<{ token: string }>();
  const [searchParams] = useSearchParams();
  const dark = searchParams.get('theme') === 'dark';
  const { results, loading, notFound, error, live } = useLiveResults(token);

  useNoindexTitle(results ? L.pageTitle(results.formTitle) : L.genericTitle);

  const shell = `min-h-screen w-full ${dark ? 'bg-slate-950 text-slate-50' : 'bg-slate-50 text-slate-900'}`;

  if (loading) {
    return (
      <main className={`${shell} flex items-center justify-center`}>
        <p role="status" className="text-2xl">
          {L.loading}
        </p>
      </main>
    );
  }

  if (notFound || (!results && !error)) {
    return (
      <main className={`${shell} flex items-center justify-center p-6`}>
        <div className="max-w-xl text-center">
          <h1 className="text-3xl font-semibold mb-3">{L.notFoundTitle}</h1>
          <p
            className={`text-xl ${dark ? 'text-slate-300' : 'text-slate-600'}`}
          >
            {L.notFoundMessage}
          </p>
        </div>
      </main>
    );
  }

  if (!results) {
    return (
      <main className={`${shell} flex items-center justify-center p-6`}>
        <div role="alert" className="max-w-xl text-center">
          <h1 className="text-3xl font-semibold mb-3">{L.errorTitle}</h1>
          <p
            className={`text-xl ${dark ? 'text-slate-300' : 'text-slate-600'}`}
          >
            {L.errorMessage}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className={shell}>
      <div className="mx-auto max-w-7xl px-5 py-8 md:px-10 md:py-12">
        <header className="mb-8 md:mb-12 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <p
              className={`mb-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-base font-medium ${dark ? 'bg-slate-800 text-slate-200' : 'bg-white text-slate-700 border border-slate-200'}`}
            >
              <span aria-hidden="true" className="relative flex h-3 w-3">
                {live && (
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 animate-ping motion-reduce:animate-none" />
                )}
                <span
                  className={`relative inline-flex h-3 w-3 rounded-full ${live ? 'bg-emerald-500' : 'bg-amber-500'}`}
                />
              </span>
              <span data-testid="live-indicator">
                {live ? L.live : L.refreshing}
              </span>
            </p>
            <h1
              title={results.formTitle}
              className="line-clamp-2 text-3xl md:text-5xl lg:text-6xl font-bold leading-tight break-words"
            >
              {results.formTitle}
            </h1>
          </div>
          <div className="md:text-right">
            <div
              data-testid="live-total"
              role="status"
              aria-live="polite"
              aria-atomic="true"
              aria-label={`${results.totalResponses} ${L.responses(results.totalResponses)}`}
              className="text-6xl md:text-8xl lg:text-9xl font-extrabold tabular-nums leading-none"
            >
              {results.totalResponses}
            </div>
            <p
              className={`mt-2 whitespace-nowrap text-xl md:text-2xl ${dark ? 'text-slate-300' : 'text-slate-600'}`}
            >
              {L.totalLabel}
            </p>
          </div>
        </header>

        {results.questions.length === 0 ? (
          <p className="text-xl">{L.noQuestions}</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {results.questions.map((question) => (
              <QuestionCard
                key={question.fieldId}
                question={question}
                dark={dark}
              />
            ))}
          </div>
        )}

        <footer
          className={`mt-10 text-center text-base ${dark ? 'text-slate-500' : 'text-slate-400'}`}
        >
          {L.poweredBy}
        </footer>
      </div>
    </main>
  );
}
