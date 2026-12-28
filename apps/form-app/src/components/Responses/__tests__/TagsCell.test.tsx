import { act, fireEvent, render, screen } from '@testing-library/react';
import { TagsCell } from '../TagsCell';

const mockDeleteTag = jest.fn();
const mockToastError = jest.fn();

jest.mock('../../../graphql/mutations', () => ({
  ADD_TAG_TO_RESPONSE: 'add',
  REMOVE_TAG_FROM_RESPONSE: 'remove',
  CREATE_TAG: 'create',
  DELETE_TAG: 'delete',
}));
jest.mock('../../../graphql/queries', () => ({ GET_FORM_TAGS: 'tags' }));
jest.mock('@apollo/client', () => ({ gql: () => ({}) }));
jest.mock('@apollo/client/react', () => ({
  useMutation: (doc: string) => [doc === 'delete' ? mockDeleteTag : jest.fn(), { loading: false }],
}));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const pass = ({ children }: any) => React.createElement('div', null, children);
  return {
    Popover: pass,
    PopoverContent: pass,
    PopoverTrigger: pass,
    Command: pass,
    CommandInput: React.forwardRef(() => null),
    CommandList: pass,
    CommandEmpty: () => null,
    CommandGroup: pass,
    CommandItem: pass,
    toastError: (...args: any[]) => mockToastError(...args),
  };
});

const renderCell = () =>
  render(
    <TagsCell
      response={{ id: 'r1', tags: [] } as any}
      formId="form-1"
      formTags={[{ id: 'tag-1', name: 'Urgent', color: '#ef4444' }]}
      t={(key) => key}
    />
  );

beforeEach(() => jest.clearAllMocks());

it('deletes a tag only after a second click', async () => {
  mockDeleteTag.mockResolvedValue({ data: { deleteTag: true } });
  renderCell();
  const button = screen.getByLabelText('table.tags.deleteTag');

  fireEvent.click(button);
  expect(mockDeleteTag).not.toHaveBeenCalled();

  await act(async () => { fireEvent.click(button); });
  expect(mockDeleteTag).toHaveBeenCalledWith({ variables: { id: 'tag-1', formId: 'form-1' } });
  expect(mockToastError).not.toHaveBeenCalled();
});

it('reports a tag that could not be deleted', async () => {
  mockDeleteTag.mockResolvedValue({ data: { deleteTag: false } });
  renderCell();
  const button = screen.getByLabelText('table.tags.deleteTag');
  fireEvent.click(button);
  await act(async () => { fireEvent.click(button); });
  expect(mockToastError).toHaveBeenCalledWith('table.tags.deleteTagFailed');
});
