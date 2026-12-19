import { isUsableTemplate } from '../templateQuality';

describe('isUsableTemplate', () => {
  it('accepts a template with a category or a real description', () => {
    expect(isUsableTemplate({ name: 'Survey', category: 'Feedback', description: '' })).toBe(true);
    expect(isUsableTemplate({ name: 'Survey', category: null, description: 'Collect feedback from guests' })).toBe(true);
  });

  it('rejects stray entries without a name, category and real description', () => {
    expect(isUsableTemplate({ name: 'Email Notification', category: null, description: 'omm' })).toBe(false);
    expect(isUsableTemplate({ name: '  ', category: 'Feedback' })).toBe(false);
    expect(isUsableTemplate(null)).toBe(false);
  });
});
