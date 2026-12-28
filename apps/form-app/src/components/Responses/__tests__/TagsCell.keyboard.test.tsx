import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TagsCell } from '../TagsCell';

// Runs against the real cmdk list: its root key handling is what these tests are about.
const mockMutations: Record<string, jest.Mock> = { add: jest.fn(), remove: jest.fn(), create: jest.fn(), delete: jest.fn() };

jest.mock('../../../graphql/mutations', () => ({
  ADD_TAG_TO_RESPONSE: 'add',
  REMOVE_TAG_FROM_RESPONSE: 'remove',
  CREATE_TAG: 'create',
  DELETE_TAG: 'delete',
}));
jest.mock('../../../graphql/queries', () => ({ GET_FORM_TAGS: 'tags' }));
jest.mock('@apollo/client', () => ({ gql: () => ({}) }));
jest.mock('@apollo/client/react', () => ({
  useMutation: (doc: string) => [mockMutations[doc], { loading: false }],
}));
jest.mock('@dculus/ui', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ...jest.requireActual('../../../../../../packages/ui/src/command'),
    Popover: Pass,
    PopoverContent: Pass,
    PopoverTrigger: Pass,
    toastError: jest.fn(),
  };
});

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockMutations.delete.mockResolvedValue({ data: { deleteTag: true } });
  render(
    <TagsCell
      response={{ id: 'r1', tags: [] } as any}
      formId="form-1"
      formTags={[
        { id: 'tag-1', name: 'Urgent', color: '#ef4444' },
        { id: 'tag-2', name: 'Follow up', color: '#3b82f6' },
      ]}
      t={(key, options) => (options?.values?.name ? `${key}:${options.values.name}` : key)}
    />
  );
});

const deleteButton = (name: string) => screen.getByLabelText(`table.tags.deleteTag:${name}`);

it.each([['Enter', '{Enter}'], ['Space', ' ']])('%s on the delete button confirms, then deletes, and never toggles the tag', async (_key, press) => {
  const user = userEvent.setup();
  deleteButton('Urgent').focus();

  await user.keyboard(press);
  expect(deleteButton('Urgent')).toHaveTextContent('table.tags.deleteTagConfirm');
  expect(mockMutations.delete).not.toHaveBeenCalled();

  await user.keyboard(press);
  await waitFor(() => expect(mockMutations.delete).toHaveBeenCalledWith({ variables: { id: 'tag-1', formId: 'form-1' } }));
  expect(mockMutations.add).not.toHaveBeenCalled();
  expect(mockMutations.remove).not.toHaveBeenCalled();
});

it('keeps the row selected while it asks for confirmation', async () => {
  const user = userEvent.setup();
  await user.click(deleteButton('Urgent'));
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Urgent');

  screen.getByRole('combobox').focus();
  await user.keyboard('{Enter}');
  expect(mockMutations.add).toHaveBeenCalledWith({ variables: { responseId: 'r1', tagId: 'tag-1' } });
});

it('still finds a tag by name', async () => {
  const user = userEvent.setup();
  await user.type(screen.getByRole('combobox'), 'follow');
  expect(screen.getByText('Follow up')).toBeInTheDocument();
  expect(screen.queryByText('Urgent')).not.toBeInTheDocument();
});
