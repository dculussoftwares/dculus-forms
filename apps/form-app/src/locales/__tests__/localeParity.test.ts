import fs from 'fs';
import path from 'path';

const LOCALES_DIR = path.resolve(__dirname, '..');

const flatten = (node: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> => {
  if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      flatten(value, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out[prefix] = String(node);
  }
  return out;
};

const load = (locale: string) =>
  Object.fromEntries(
    fs
      .readdirSync(path.join(LOCALES_DIR, locale))
      .filter((file) => file.endsWith('.json'))
      .map((file) => [
        file.replace(/\.json$/, ''),
        flatten(JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, locale, file), 'utf8'))),
      ]),
  );

const en = load('en');
const ta = load('ta');

describe('locale parity (en / ta)', () => {
  it('has the same namespaces in both languages', () => {
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
  });

  it.each(Object.keys(en))('%s has identical keys in en and ta', (namespace) => {
    const enKeys = Object.keys(en[namespace]).sort();
    const taKeys = Object.keys(ta[namespace] ?? {}).sort();
    expect({ missingInTa: enKeys.filter((k) => !taKeys.includes(k)) }).toEqual({ missingInTa: [] });
    expect({ missingInEn: taKeys.filter((k) => !enKeys.includes(k)) }).toEqual({ missingInEn: [] });
  });

  it('keeps the same {{placeholders}} in both languages', () => {
    const placeholders = (text: string) => (text.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((p) => p.replace(/\s/g, '')).sort();
    const mismatches: string[] = [];
    for (const namespace of Object.keys(en)) {
      for (const [key, text] of Object.entries(en[namespace])) {
        const taText = ta[namespace]?.[key];
        if (taText !== undefined && placeholders(text).join() !== placeholders(taText).join()) {
          mismatches.push(`${namespace}.${key}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('does not use the mistranslated Tamil terms from the QA pass', () => {
    const banned = ['வானொலி', 'பணக்கார உரை', 'வரம்பற்ற வடிவங்கள்', 'வடிவ பதிவுகள்', 'கட்டாயமிலியாக்கு'];
    const hits: string[] = [];
    for (const namespace of Object.keys(ta)) {
      for (const [key, text] of Object.entries(ta[namespace])) {
        if (banned.some((term) => text.includes(term))) hits.push(`${namespace}.${key}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
