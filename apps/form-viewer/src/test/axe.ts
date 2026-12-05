/**
 * Runs axe-core over a jsdom render and returns its violations.
 *
 * jsdom has no layout or stylesheet (Tailwind classes resolve to nothing), so
 * rules that need rendered pixels are switched off here: colour contrast is
 * covered by the token contrast unit tests in packages/ui instead. `region` is
 * off because a component rendered on its own is not a whole page with landmarks.
 */
import axe from 'axe-core';

const DISABLED_RULES = ['color-contrast', 'color-contrast-enhanced', 'region'];

export interface AxeFinding {
  id: string;
  impact: string | null | undefined;
  help: string;
  targets: string[];
}

export async function axeFindings(container: Element): Promise<AxeFinding[]> {
  const results = await axe.run(container, {
    rules: Object.fromEntries(DISABLED_RULES.map((id) => [id, { enabled: false }])),
    resultTypes: ['violations'],
  });
  return results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    targets: violation.nodes.map((node) => node.target.join(' ')),
  }));
}

/** One line per rule and offending node, for assertion messages. */
export const describeFindings = (findings: AxeFinding[]): string =>
  findings.map((f) => `${f.id} (${f.impact}): ${f.help}\n    ${f.targets.join('\n    ')}`).join('\n');
