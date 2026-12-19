/**
 * Tiny built-in translations for the few accessible labels baked into shared
 * UI primitives (dialog close, pagination, sidebar toggle, table footer).
 *
 * The primitives have no access to an app's locale context, so they follow the
 * document language, which form-app keeps in sync with the selected locale.
 * Unknown languages fall back to English.
 */
const UI_STRINGS = {
  en: {
    close: 'Close',
    previous: 'Previous',
    next: 'Next',
    previousPage: 'Go to previous page',
    nextPage: 'Go to next page',
    toggleSidebar: 'Toggle Sidebar',
    rows: 'Rows:',
    of: 'of',
    shortTextPlaceholder: 'Your answer',
    longTextPlaceholder: 'Write your answer here…',
    pickDate: 'Pick a date',
    pickDateRange: 'Pick a date range',
  },
  ta: {
    close: 'மூடு',
    previous: 'முந்தையது',
    next: 'அடுத்தது',
    previousPage: 'முந்தைய பக்கத்திற்குச் செல்லவும்',
    nextPage: 'அடுத்த பக்கத்திற்குச் செல்லவும்',
    toggleSidebar: 'பக்கப்பட்டியை மாற்று',
    rows: 'வரிசைகள்:',
    of: '/',
    shortTextPlaceholder: 'உங்கள் பதில்',
    longTextPlaceholder: 'உங்கள் பதிலை இங்கே எழுதவும்…',
    pickDate: 'தேதியைத் தேர்ந்தெடுக்கவும்',
    pickDateRange: 'தேதி வரம்பைத் தேர்ந்தெடுக்கவும்',
  },
} as const;

export type UiStringKey = keyof (typeof UI_STRINGS)['en'];

export function uiString(key: UiStringKey): string {
  const lang =
    typeof document !== 'undefined' ? document.documentElement.lang.toLowerCase().split('-')[0] : 'en';
  const table = (UI_STRINGS as Record<string, Record<UiStringKey, string>>)[lang] ?? UI_STRINGS.en;
  return table[key];
}
