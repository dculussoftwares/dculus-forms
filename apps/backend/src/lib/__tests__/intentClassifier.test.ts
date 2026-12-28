import { describe, it, expect } from 'vitest';
import { classifyIntent, intentToModelTier, intentToToolTier } from '../intentClassifier.js';

describe('classifyIntent', () => {
  // ── Complex intents ──────────────────────────────────────────────────────
  describe('complex intents → mini model', () => {
    it.each([
      ['analyze this form', 'complex'],
      ['analyse the form and give feedback', 'complex'],
      ['review all my fields', 'complex'],
      ['audit the form structure', 'complex'],
      ['remix this form into a job application', 'complex'],
      ['transform this form for medical use', 'complex'],
      ['suggest improvements for the form', 'complex'],
      ['suggest validation rules for all fields', 'complex'],
      ['recommend changes to the structure', 'complex'],
      ['generate all fields for a contact form', 'complex'],
      ['create a complete set of fields for registration', 'complex'],
      ['merge page 1 and page 2 together', 'complex'],
      ['combine all pages into one', 'complex'],
      ['consolidate the pages', 'complex'],
      ['reorganize the form', 'complex'],
      ['restructure the pages', 'complex'],
      ['make this form better', 'complex'],
      ["what's wrong with my form", 'complex'],
      ['improve the form flow', 'complex'],
      ['apply validation to all fields', 'complex'],
      ['add validation rules to every field', 'complex'],
    ])('"%s" → %s', (message, expected) => {
      expect(classifyIntent(message)).toBe(expected);
    });
  });

  // ── Simple intents ───────────────────────────────────────────────────────
  describe('simple intents → nano model', () => {
    it.each([
      ['add an email field', 'simple'],
      ['create a text field called "Full Name"', 'simple'],
      ['insert a date field after the email', 'simple'],
      ['add a dropdown for country', 'simple'],
      ['put a checkbox field at the end', 'simple'],
      ['rename the "Name" field to "Full Name"', 'simple'],
      ['change the label of this field', 'simple'],
      ['remove the phone number field', 'simple'],
      ['delete the last page', 'simple'],
      ['make the email field required', 'simple'],
      ['set all these fields as optional', 'simple'],
      ['reorder the fields on page 2', 'simple'],
      ['move the phone field to the top', 'simple'],
      ['swap the first two fields', 'simple'],
      ['update the placeholder text', 'simple'],
      ['change the hint for this field', 'simple'],
      ['edit the options for the dropdown', 'simple'],
      ['add a new page', 'simple'],
      ['rename page 2 to "Contact Info"', 'simple'],
      ['change the button text', 'simple'],
      ['update the intro header', 'simple'],
      ['modify the CTA label', 'simple'],
      ['move the phone field above email', 'simple'],
    ])('"%s" → %s', (message, expected) => {
      expect(classifyIntent(message)).toBe(expected);
    });
  });

  // ── Question intents ─────────────────────────────────────────────────────
  describe('question intents → nano model, no agent', () => {
    it.each([
      ['what field types do you support?', 'question'],
      ['how do I add conditional logic?', 'question'],
      ['can you help me with validation?', 'question'],
      ['can you explain what a checkbox field is?', 'question'],
      ["what's the difference between radio and checkbox?", 'question'],
      ['do you support file uploads?', 'question'],
      ['what are the available field types?', 'question'],
      ['explain how pages work', 'question'],
      ['do you have a date field option?', 'question'],
    ])('"%s" → %s', (message, expected) => {
      expect(classifyIntent(message)).toBe(expected);
    });
  });

  // ── Fallback ─────────────────────────────────────────────────────────────
  describe('ambiguous / short messages → simple (cost-saving default)', () => {
    it.each([
      ['ok', 'simple'],
      ['thanks', 'simple'],
      ['yes please', 'simple'],
      ['', 'simple'],
      ['looks good', 'simple'],
    ])('"%s" → simple', (message) => {
      expect(classifyIntent(message)).toBe('simple');
    });
  });

  // ── Complex takes priority over simple when both match ───────────────────
  it('complex pattern takes priority over simple pattern', () => {
    // "analyze" is complex even though the message contains "field"
    expect(classifyIntent('analyze all the fields')).toBe('complex');
  });

  // ── Automation requests → complex ─────────────────────────────────────
  // Deliberate cost/quality tradeoff: automation has external side effects and its
  // tools are full-tier only, so even simple-sounding phrasing routes to mini.
  describe('automation requests → complex (never the cheap path)', () => {
    it.each([
      ['add a webhook when the form is submitted', 'complex'],
      ['set up a webhook to https://example.com', 'complex'],
      ['create an email notification plugin', 'complex'],
      ['send an email to admin@example.com when someone submits', 'complex'],
      ['email me when the form gets a response', 'complex'],
      ['notify the team on every submission', 'complex'],
      ['turn off the webhook', 'complex'],
      ['disable the Slack integration', 'complex'],
      ['list my integrations', 'complex'],
      ['send responses to Google Sheets', 'complex'],
      ['add every submission to an Excel file', 'complex'],
      ['pause the newsletter automation', 'complex'],
    ])('"%s" → %s', (message, expected) => {
      expect(classifyIntent(message)).toBe(expected);
    });

    // Guard against over-widening: ordinary field edits must stay on the nano path.
    it.each([
      ['add an email field', 'simple'],
      ['make the email field required', 'simple'],
      ['add a text field for feedback', 'simple'],
      ['rename the second page', 'simple'],
    ])('"%s" still routes to %s', (message, expected) => {
      expect(classifyIntent(message)).toBe(expected);
    });

    // The quiz-grading plugin is deprecated (native quiz mode replaces it, see Form
    // Settings → Quiz) and the AI no longer proposes it, so quiz phrasing must no longer
    // route to the plugin-creation (complex) path — it falls through to the default tier.
    it.each([
      ['grade this quiz automatically', 'simple'],
    ])('"%s" no longer routes to plugin creation — now %s', (message, expected) => {
      expect(classifyIntent(message)).toBe(expected);
    });

    // A pass mark is a native quiz setting now (proposeSettingsChange, full tier only)
    it('routes a quiz pass mark to the settings tools', () => {
      expect(classifyIntent('set up quiz grading with a 60% pass mark')).toBe('complex');
    });
  });
});

describe('intentToModelTier', () => {
  it('maps simple → nano', () => expect(intentToModelTier('simple')).toBe('nano'));
  it('maps question → nano', () => expect(intentToModelTier('question')).toBe('nano'));
  it('maps complex → mini', () => expect(intentToModelTier('complex')).toBe('mini'));
});

describe('intentToToolTier', () => {
  it('maps question → minimal', () => expect(intentToToolTier('question')).toBe('minimal'));
  it('maps simple → core', () => expect(intentToToolTier('simple')).toBe('core'));
  it('maps complex → full', () => expect(intentToToolTier('complex')).toBe('full'));
});
