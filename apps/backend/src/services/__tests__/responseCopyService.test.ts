import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FieldType, deserializeFormSchema } from '@dculus/types';
import { sendResponseCopyIfEnabled, buildResponseSummaryRows, withoutHiddenFieldValues } from '../responseCopyService.js';
import { sendEmail } from '../emailService.js';
import { resolveResponsePdfAttachment } from '../pdfTemplateService.js';
import { checkUsageExceeded } from '../../subscriptions/usageService.js';
import { logger } from '../../lib/logger.js';

vi.mock('../emailService.js');
vi.mock('../formEmailBrand.js', () => ({ getFormEmailBrand: vi.fn(async () => null) }));
vi.mock('../pdfTemplateService.js');
vi.mock('../../lib/prisma.js', () => ({ prisma: {} }));
vi.mock('../../subscriptions/usageService.js', () => ({ checkUsageExceeded: vi.fn() }));

const formSchemaWithEmailField = {
  pages: [
    {
      id: 'page-1',
      title: 'Page 1',
      fields: [
        { id: 'f-email', type: FieldType.EMAIL_FIELD, label: 'Your Email' },
        { id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Full Name' },
      ],
    },
  ],
};

const baseForm = {
  id: 'form-123',
  organizationId: 'org-123',
  title: 'Feedback Form',
  formSchema: formSchemaWithEmailField,
};

const baseResponse = {
  id: 'response-1',
  data: { 'f-email': 'respondent@example.com', 'f-name': 'Alice' },
};

describe('sendResponseCopyIfEnabled', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkUsageExceeded).mockResolvedValue({
      viewsExceeded: false,
      submissionsExceeded: false,
      emailsExceeded: false,
    });
  });

  it('does nothing when responseCopy is not enabled', async () => {
    await sendResponseCopyIfEnabled({
      form: { ...baseForm, settings: { responseCopy: { enabled: false, mode: 'always' } } },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does nothing when settings are absent entirely', async () => {
    await sendResponseCopyIfEnabled({
      form: { ...baseForm, settings: null },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('skips sending in respondentChoice mode when consent is false', async () => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: { responseCopy: { enabled: true, mode: 'respondentChoice', emailFieldId: 'f-email' } },
      },
      response: baseResponse,
      consent: false,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends in respondentChoice mode when consent is true', async () => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: { responseCopy: { enabled: true, mode: 'respondentChoice', emailFieldId: 'f-email' } },
      },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'respondent@example.com', attachments: undefined })
    );
  });

  it('defaults to requiring consent for any mode value other than the literal "always" (defense in depth against an unvalidated mode)', async () => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        // `mode` has no GraphQL enum — simulate a stored value that isn't one of
        // the two values the frontend RadioGroup can produce.
        settings: { responseCopy: { enabled: true, mode: 'not-a-real-mode' as any, emailFieldId: 'f-email' } },
      },
      response: baseResponse,
      consent: false,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends in always mode regardless of consent', async () => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: { responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email' } },
      },
      response: baseResponse,
      consent: false,
    });

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'respondent@example.com' }));
  });

  it.each([
    'a@example.com, b@example.org',
    'a@example.com;b@example.org',
    'a@example.com b@example.org',
    'a@example.com\r\nBcc: victim@example.org',
    'Alice <a@example.com>',
  ])('refuses to send to a non-single recipient %j (S03-04)', async (value) => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: { responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email' } },
      },
      response: { ...baseResponse, data: { ...baseResponse.data, 'f-email': value } },
      consent: true,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does nothing when no emailFieldId is configured', async () => {
    await sendResponseCopyIfEnabled({
      form: { ...baseForm, settings: { responseCopy: { enabled: true, mode: 'always' } } },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does nothing when the form has no schema', async () => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        formSchema: null,
        settings: { responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email' } },
      },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('skips when the configured email field no longer exists on the form', async () => {
    const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: { responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-deleted' } },
      },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(loggerWarn).toHaveBeenCalledWith(
      'Response copy skipped: configured email field no longer exists on the form',
      expect.objectContaining({ emailFieldId: 'f-deleted' })
    );
    loggerWarn.mockRestore();
  });

  it('skips silently when the recipient field is blank on this response', async () => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: { responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email' } },
      },
      response: { id: 'response-2', data: { 'f-email': '', 'f-name': 'Bob' } },
      consent: true,
    });

    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('attaches the generated PDF and sends no Q&A summary when a template is configured', async () => {
    vi.mocked(resolveResponsePdfAttachment).mockResolvedValue({
      attachment: { filename: 'copy.pdf', content: Buffer.from('%PDF-1.4'), contentType: 'application/pdf' },
    });

    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: {
          responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email', pdfTemplateId: 'template-1' },
        },
      },
      response: baseResponse,
      consent: true,
    });

    expect(resolveResponsePdfAttachment).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ pdfTemplateId: 'template-1', formId: 'form-123', responseId: 'response-1' })
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [{ filename: 'copy.pdf', content: expect.any(Buffer), contentType: 'application/pdf' }],
      })
    );
  });

  it('falls back to the Q&A summary when PDF generation fails', async () => {
    const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    vi.mocked(resolveResponsePdfAttachment).mockResolvedValue({ error: 'template not found' });

    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: {
          responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email', pdfTemplateId: 'template-1' },
        },
      },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ attachments: undefined, to: 'respondent@example.com' }));
    loggerWarn.mockRestore();
  });

  it('uses a custom subject when configured, and a default otherwise', async () => {
    await sendResponseCopyIfEnabled({
      form: {
        ...baseForm,
        settings: {
          responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email', subject: 'Custom subject' },
        },
      },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Custom subject' }));

    vi.clearAllMocks();

    await sendResponseCopyIfEnabled({
      form: { ...baseForm, settings: { responseCopy: { enabled: true, mode: 'always', emailFieldId: 'f-email' } } },
      response: baseResponse,
      consent: true,
    });

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Your response to Feedback Form' }));
  });
});

describe('buildResponseSummaryRows', () => {
  const schema = {
    pages: [
      {
        id: 'page-1',
        title: 'Page 1',
        fields: [
          { id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Full Name' },
          { id: 'f-opts', type: FieldType.CHECKBOX_FIELD, label: 'Interests', options: ['A', 'B'] },
          { id: 'f-file', type: FieldType.FILE_UPLOAD_FIELD, label: 'Attachment' },
          { id: 'f-intro', type: FieldType.RICH_TEXT_FIELD, content: '<p>Welcome</p>' },
        ],
      },
    ],
  };

  it('formats text, checkbox, and file-upload answers, and skips non-fillable fields', () => {
    const rows = buildResponseSummaryRows(deserializeFormSchema(schema), {
      'f-name': 'Bob <script>',
      'f-opts': ['A', 'B'],
      'f-file': ['responses/form-123/resp-1/photo.png'],
    });

    expect(rows).toHaveLength(3); // f-intro (RichTextFormField) excluded
    expect(rows[0]).toEqual({ label: 'Full Name', answer: 'Bob &lt;script&gt;' });
    expect(rows[1]).toEqual({ label: 'Interests', answer: 'A, B' });
    expect(rows[2]).toEqual({ label: 'Attachment', answer: 'photo.png' });
  });

  it("never includes a hidden field in the respondent's copy", () => {
    const withHidden = {
      pages: [
        {
          ...schema.pages[0],
          fields: [...schema.pages[0].fields, { id: 'f-src', type: FieldType.HIDDEN_FIELD, label: 'Source' }],
        },
      ],
    };
    const rows = buildResponseSummaryRows(deserializeFormSchema(withHidden), { 'f-src': 'newsletter' });
    expect(rows.map((r) => r.label)).not.toContain('Source');
  });

  it('drops hidden-field values from data the respondent receives (summary and PDF)', () => {
    const withHidden = deserializeFormSchema({
      pages: [{ ...schema.pages[0], fields: [...schema.pages[0].fields, { id: 'f-src', type: FieldType.HIDDEN_FIELD, label: 'Source' }] }],
    });
    expect(withoutHiddenFieldValues(withHidden, { 'f-name': 'Bob', 'f-src': 'newsletter' })).toEqual({ 'f-name': 'Bob' });
  });

  it('shows a question quoting an earlier answer as the respondent saw it, escaped', () => {
    const withRecall = {
      pages: [
        {
          ...schema.pages[0],
          fields: [...schema.pages[0].fields, { id: 'f-q', type: FieldType.TEXT_INPUT_FIELD, label: 'Thanks {{f-name}}!' }],
        },
      ],
    };
    const rows = buildResponseSummaryRows(deserializeFormSchema(withRecall), { 'f-name': 'Bob <b>' });
    expect(rows[rows.length - 1].label).toBe('Thanks Bob &lt;b&gt;!');
  });

  it('renders an em-dash placeholder for missing answers', () => {
    const rows = buildResponseSummaryRows(deserializeFormSchema(schema), {});
    expect(rows.every((r) => r.answer === '&mdash;')).toBe(true);
  });
});
