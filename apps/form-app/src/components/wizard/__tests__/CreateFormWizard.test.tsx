import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CreateFormWizard from '../../../pages/CreateFormWizard';
import { isWorkingQuizTemplate, quizDefaultsFromTemplate } from '../quizTemplates';
import en from '../../../locales/en/createFormWizard.json';
import ta from '../../../locales/ta/createFormWizard.json';

let mockFlag = true;
let mockTemplates: any[] = [];
const mockCreateForm = jest.fn();
const mockNavigate = jest.fn();

jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const tag = (name: string) => ({ variant: _variant, size: _size, ...props }: any) => React.createElement(name, props);
  return {
    Button: tag('button'),
    Input: tag('input'),
    Textarea: tag('textarea'),
    Badge: tag('span'),
    LoadingSpinner: () => null,
    toastError: jest.fn(),
  };
});
jest.mock('@apollo/client/react', () => ({
  useMutation: () => [mockCreateForm],
  useQuery: () => ({ data: { templates: mockTemplates }, loading: false }),
}));
jest.mock('../../../graphql/mutations', () => ({}));
jest.mock('../../../graphql/templates', () => ({}));
jest.mock('@/hooks', () => ({ useAppConfig: () => ({ organizationId: 'org-1' }) }));
jest.mock('../../../hooks/useOrgBrandKit', () => ({ useOrgBrandKit: () => ({}) }));
jest.mock('../../form-builder/design/LookPicker', () => ({ LookPicker: () => null }));
jest.mock('../../form-builder/tabs/layout/LayoutThumbnails', () => ({ LayoutThumbnails: () => null }));
jest.mock('../../form-builder/GradientSparkles.js', () => ({ GradientSparkles: () => null }));
jest.mock('../../icons/AIIcon', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../services/pexelsService', () => ({
  searchPexelsImages: jest.fn(() => Promise.resolve({ photos: [] })),
}));
jest.mock('../../../services/pixabayService', () => ({
  searchPixabayImages: jest.fn(() => Promise.resolve({ hits: [] })),
}));
jest.mock('../../utils/HoverPreviewVideo', () => ({}));
jest.mock('../../../utils/graphqlErrors', () => ({ getErrorDetails: jest.fn() }));
jest.mock('react-router', () => ({ useNavigate: () => mockNavigate }));
jest.mock('../../../lib/config', () => ({
  isCardFormsEnabled: () => mockFlag,
  getCdnEndpoint: () => '',
}));
jest.mock('../../../hooks/useTranslation', () => {
  const t = (key: string) => {
    let node: any = en;
    for (const segment of key.split('.')) node = node?.[segment];
    return typeof node === 'string' ? node : key;
  };
  return { useTranslation: () => ({ t }) };
});

const visibility = {
  totalScore: true, perQuestionCorrectness: true, correctAnswers: false,
  pointValues: false, feedback: true, passFailBadge: true,
};
const quizTemplate = (id: string, quiz: Record<string, unknown> = {}, graded = true) => ({
  id,
  name: `Template ${id}`,
  category: 'Quiz',
  formSchema: {
    layout: {},
    pages: [{ fields: [{ id: 'f1', ...(graded ? { grading: { mode: 'exact' } } : {}) }] }],
    settings: { quiz: { enabled: true, passThresholdPercent: 80, gradeRelease: 'immediate', respondentVisibility: visibility, ...quiz } },
  },
});
const plainTemplate = { id: 'plain', name: 'Template plain', category: 'General', formSchema: { layout: {}, pages: [] } };

const click = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  mockFlag = true;
  mockTemplates = [plainTemplate, quizTemplate('trivia'), quizTemplate('ungraded', {}, false)];
  mockCreateForm.mockReset().mockResolvedValue({ data: { createForm: { id: 'form-1' } } });
  mockNavigate.mockReset();
});

describe('create screen', () => {
  it('asks all three questions on one screen with Form and Classic preselected and no start mode chosen', () => {
    render(<CreateFormWizard />);
    expect(screen.getByText('1. What are you making?')).toBeInTheDocument();
    expect(screen.getByText('2. How should people answer?')).toBeInTheDocument();
    expect(screen.getByText('3. How do you want to start?')).toBeInTheDocument();
    expect(screen.getByTestId('wizard-type-form')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('wizard-form-style-classic')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('wizard-form-style-cards')).toHaveAttribute('aria-checked', 'false');
    for (const mode of ['ai', 'template', 'blank']) {
      expect(screen.getByTestId(`wizard-start-${mode}`)).toHaveAttribute('aria-checked', 'false');
    }
    expect(screen.getByTestId('wizard-next')).toBeDisabled();
    click('wizard-start-blank');
    expect(screen.getByTestId('wizard-next')).toBeEnabled();
  });

  it('hides the style question and renumbers when card forms are off', () => {
    mockFlag = false;
    render(<CreateFormWizard />);
    expect(screen.queryByTestId('wizard-form-style-section')).not.toBeInTheDocument();
    expect(screen.getByText('2. How do you want to start?')).toBeInTheDocument();
  });

  it('creates a card form from blank and offers to change the style instead of asking again', async () => {
    render(<CreateFormWizard />);
    click('wizard-form-style-cards');
    click('wizard-start-blank');
    click('wizard-next');
    expect(screen.getByTestId('wizard-form-style-summary')).toHaveTextContent('Card form');
    expect(screen.queryByTestId('wizard-form-style-section')).not.toBeInTheDocument();
    fireEvent.click(button('Create Form'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    const { input } = mockCreateForm.mock.calls[0][0].variables;
    expect(input.formSchema.layout.pageMode).toBe('cards');
    expect(input.settings).toBeUndefined();
  });

  it('names a blank form from the appearance step and falls back to Untitled form', async () => {
    render(<CreateFormWizard />);
    click('wizard-start-blank');
    click('wizard-next');
    fireEvent.change(screen.getByTestId('wizard-form-name'), { target: { value: '  Event RSVP  ' } });
    fireEvent.click(button('Create Form'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    const { input } = mockCreateForm.mock.calls[0][0].variables;
    expect(input.title).toBe('Event RSVP');
    // The welcome screen starts from the form's own title, not a layout sample headline
    expect(input.formSchema.layout.content).toBe('<h1>Event RSVP</h1>');
  });

  it('creates an unnamed blank form as Untitled form', async () => {
    render(<CreateFormWizard />);
    click('wizard-start-blank');
    click('wizard-next');
    fireEvent.click(button('Create Form'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect(mockCreateForm.mock.calls[0][0].variables.input.title).toBe('Untitled form');
  });

  it('lets the style be changed on the appearance step', async () => {
    render(<CreateFormWizard />);
    click('wizard-start-blank');
    click('wizard-next');
    click('wizard-form-style-change');
    click('wizard-form-style-classic');
    fireEvent.click(button('Create Form'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect('pageMode' in mockCreateForm.mock.calls[0][0].variables.input.formSchema.layout).toBe(false);
  });

  it('writes no pageMode when card forms are off', async () => {
    mockFlag = false;
    render(<CreateFormWizard />);
    click('wizard-start-blank');
    click('wizard-next');
    fireEvent.click(button('Create Form'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect('pageMode' in mockCreateForm.mock.calls[0][0].variables.input.formSchema.layout).toBe(false);
  });

  it('attaches settings.quiz for a blank quiz', async () => {
    render(<CreateFormWizard />);
    click('wizard-type-quiz');
    click('wizard-start-blank');
    click('wizard-next');
    fireEvent.change(screen.getByPlaceholderText(/World Capitals Trivia/), { target: { value: 'My quiz' } });
    fireEvent.click(button('Continue'));
    fireEvent.click(button('Create Form'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect(mockCreateForm.mock.calls[0][0].variables.input.settings.quiz.enabled).toBe(true);
  });
});

describe('templates', () => {
  it('offers a form no working quiz template', () => {
    render(<CreateFormWizard />);
    click('wizard-start-template');
    click('wizard-next');
    expect(screen.getAllByTestId('template-card')).toHaveLength(2);
    expect(screen.getByText('Template plain')).toBeInTheDocument();
  });

  it('keeps a quiz template without grading reachable from the form list', () => {
    render(<CreateFormWizard />);
    click('wizard-start-template');
    click('wizard-next');
    expect(screen.getByText('Template ungraded')).toBeInTheDocument();
    expect(screen.queryByText('Template trivia')).not.toBeInTheDocument();
  });

  it('honours the style shown on the first screen over a classic template', async () => {
    mockTemplates = [plainTemplate];
    render(<CreateFormWizard />);
    click('wizard-form-style-classic');
    click('wizard-start-template');
    click('wizard-next');
    click('template-card');
    expect(screen.getByTestId('wizard-form-style-summary')).toHaveTextContent('Classic form');
    fireEvent.click(button('Create from Template'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect(mockCreateForm.mock.calls[0][0].variables.input.pageMode).toBe('multipage');
  });

  it('keeps a classic template classic when the owner never picked a style', async () => {
    mockTemplates = [plainTemplate];
    render(<CreateFormWizard />);
    click('wizard-start-template');
    click('wizard-next');
    click('template-card');
    expect(screen.getByTestId('wizard-form-style-summary')).toHaveTextContent('Classic');
    fireEvent.click(button('Create from Template'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect(mockCreateForm.mock.calls[0][0].variables.input.pageMode).toBe('multipage');
  });

  it('keeps a card template as a card form, and honours an explicit pick over the template', async () => {
    mockTemplates = [{ ...plainTemplate, formSchema: { layout: { pageMode: 'cards' }, pages: [] } }];
    render(<CreateFormWizard />);
    click('wizard-start-template');
    click('wizard-next');
    click('template-card');
    expect(screen.getByTestId('wizard-form-style-summary')).toHaveTextContent('Card form');
    click('wizard-form-style-change');
    click('wizard-form-style-classic');
    expect(screen.queryByTestId('wizard-form-style-note')).not.toBeInTheDocument();
    fireEvent.click(button('Create from Template'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect(mockCreateForm.mock.calls[0][0].variables.input.pageMode).toBe('multipage');
  });

  it('sends the chosen style with a form template', async () => {
    mockTemplates = [plainTemplate];
    render(<CreateFormWizard />);
    click('wizard-form-style-cards');
    click('wizard-start-template');
    click('wizard-next');
    click('template-card');
    fireEvent.click(button('Create from Template'));
    await waitFor(() => expect(mockCreateForm).toHaveBeenCalled());
    expect(mockCreateForm.mock.calls[0][0].variables.input).toEqual({
      title: 'Template plain', templateId: 'plain', organizationId: 'org-1', pageMode: 'cards',
    });
  });

  it('offers a quiz only working quiz templates and creates from the confirmed details', async () => {
    render(<CreateFormWizard />);
    click('wizard-type-quiz');
    click('wizard-form-style-classic');
    click('wizard-start-template');
    click('wizard-next');
    expect(screen.getAllByTestId('template-card')).toHaveLength(1);
    click('template-card');
    click('wizard-quiz-template-continue');
    expect(screen.getByPlaceholderText(/World Capitals Trivia/)).toHaveValue('Template trivia');
    expect(screen.getByRole('spinbutton')).toHaveValue(80);
    fireEvent.click(button('Create quiz'));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/dashboard/form/form-1'));
    expect(mockCreateForm.mock.calls[0][0].variables.input).toMatchObject({
      title: 'Template trivia',
      templateId: 'trivia',
      pageMode: 'multipage',
      settings: { quiz: { enabled: true, passThresholdPercent: 80, gradeRelease: 'immediate', respondentVisibility: visibility } },
    });
  });

  it('says so when there is no quiz template', () => {
    mockTemplates = [plainTemplate];
    render(<CreateFormWizard />);
    click('wizard-type-quiz');
    click('wizard-start-template');
    click('wizard-next');
    expect(screen.getByText('No quiz templates found')).toBeInTheDocument();
  });
});

describe('quiz template rules', () => {
  it('needs enabled quiz settings and an answer key', () => {
    expect(isWorkingQuizTemplate(quizTemplate('a'))).toBe(true);
    expect(isWorkingQuizTemplate(quizTemplate('b', {}, false))).toBe(false);
    expect(isWorkingQuizTemplate(quizTemplate('c', { enabled: false }))).toBe(false);
    expect(isWorkingQuizTemplate(quizTemplate('d', { gradeRelease: 'bogus' }))).toBe(false);
    expect(isWorkingQuizTemplate(plainTemplate)).toBe(false);
  });

  it('starts a deferred-release template as immediate (a new form cannot identify respondents)', () => {
    expect(quizDefaultsFromTemplate(quizTemplate('a', { gradeRelease: 'afterReview' }), 60).gradeRelease).toBe('immediate');
    expect(quizDefaultsFromTemplate(quizTemplate('b', { gradeRelease: 'never' }), 60).gradeRelease).toBe('never');
  });
});

describe('createFormWizard locales', () => {
  it('has the same keys in English and Tamil', () => {
    const keys = (node: any, prefix = ''): string[] =>
      Object.entries(node).flatMap(([k, v]) => (typeof v === 'string' ? [`${prefix}${k}`] : keys(v, `${prefix}${k}.`)));
    expect(keys(ta).sort()).toEqual(keys(en).sort());
  });
});
