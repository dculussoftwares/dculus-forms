import { settingsToSave } from '../aiSettings';
import type { SettingsOp } from '../aiAgentTypes';

const op = (settings: Record<string, unknown>, ...changed: string[]): SettingsOp => ({
  type: 'PROPOSE_SETTINGS_CHANGE', settings, changes: changed.map((setting) => ({ setting, value: true })),
});

describe('settingsToSave', () => {
  const closeAt = op({ submissionLimits: { timeWindow: { enabled: true, endDate: '2099-05-01' } } }, 'closeAt');

  it('takes only the named limit from the card', () => {
    const maxResponses = { enabled: true, limit: 50 };
    expect(settingsToSave(closeAt, { submissionLimits: { maxResponses, timeWindow: { enabled: true, startDate: '2099-01-01', endDate: '2099-02-01' } } })).toEqual({
      submissionLimits: { maxResponses, timeWindow: { enabled: true, startDate: '2099-01-01', endDate: '2099-05-01' } },
    });
  });

  it('refuses dates that no longer fit together, but allows one whole day', () => {
    const opensOn = (startDate: string) => ({ submissionLimits: { timeWindow: { enabled: true, startDate } } });
    expect(settingsToSave(closeAt, opensOn('2099-06-01'))).toBeNull();
    expect(settingsToSave(closeAt, opensOn('2099-05-01'))).not.toBeNull();
  });

  it('can remove the last date', () => {
    const none = op({ submissionLimits: { timeWindow: { enabled: false } } }, 'closeAt');
    expect(settingsToSave(none, { submissionLimits: { timeWindow: { enabled: true, endDate: '2099-02-01' } } })).toEqual({ submissionLimits: { timeWindow: { enabled: false } } });
  });

  it('keeps quiz options and sign-in domains set in the meantime', () => {
    const card = op({
      quiz: { enabled: true, passThresholdPercent: 60, respondentVisibility: { totalScore: true, correctAnswers: false } },
      accessControl: { enabled: true, requireSignIn: true, allowedDomains: [] },
    }, 'quizPassPercent', 'requireSignIn');
    expect(settingsToSave(card, {
      quiz: { __typename: 'Q', enabled: true, passThresholdPercent: 40, resultMessagePass: 'Well done', respondentVisibility: { totalScore: false, correctAnswers: true } },
      accessControl: { allowedDomains: ['acme.com'] },
    })).toEqual({
      quiz: { enabled: true, passThresholdPercent: 60, resultMessagePass: 'Well done', respondentVisibility: { totalScore: false, correctAnswers: true } },
      accessControl: { enabled: true, requireSignIn: true, allowedDomains: ['acme.com'] },
    });
  });

  it('uses the card as it is when nothing was stored', () => {
    expect(settingsToSave(closeAt, null)).toEqual(closeAt.settings);
  });
});
