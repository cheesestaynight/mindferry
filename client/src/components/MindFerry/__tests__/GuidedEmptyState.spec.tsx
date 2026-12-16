import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { render, fireEvent } from 'test/layout-test-utils';
import {
  useAddHubSampleNotesMutation,
  useHubSampleStatusQuery,
  useRemoveHubSampleNotesMutation,
} from '~/data-provider';
import useSubmitMessage from '~/hooks/Messages/useSubmitMessage';
import GuidedEmptyState from '../GuidedEmptyState';

jest.mock('~/data-provider/Hub/queries', () => ({
  ...jest.requireActual('~/data-provider/Hub/queries'),
  useHubSampleStatusQuery: jest.fn(),
}));
jest.mock('~/data-provider/mutations', () => ({
  ...jest.requireActual('~/data-provider/mutations'),
  useAddHubSampleNotesMutation: jest.fn(),
  useRemoveHubSampleNotesMutation: jest.fn(),
}));
jest.mock('~/hooks/Messages/useSubmitMessage', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const mockStatus = useHubSampleStatusQuery as jest.Mock;
const mockAdd = useAddHubSampleNotesMutation as jest.Mock;
const mockRemove = useRemoveHubSampleNotesMutation as jest.Mock;
const mockSubmit = useSubmitMessage as jest.Mock;

describe('GuidedEmptyState', () => {
  let addMutate: jest.Mock;
  let removeMutate: jest.Mock;
  let submitMessage: jest.Mock;

  beforeEach(() => {
    addMutate = jest.fn();
    removeMutate = jest.fn();
    submitMessage = jest.fn();
    mockAdd.mockReturnValue({ mutate: addMutate, isLoading: false, isError: false });
    mockRemove.mockReturnValue({ mutate: removeMutate, isLoading: false, isError: false });
    mockSubmit.mockReturnValue({ submitMessage });
    mockStatus.mockReturnValue({
      data: { sampleCount: 0, ownNoteCount: 0 },
      isLoading: false,
      isError: false,
    });
  });

  it('offers the sample Library and previews the starter tasks when the Library is empty', () => {
    const { getByText, getByRole, queryByRole } = render(<GuidedEmptyState />);

    expect(getByText('Start with your Library')).toBeInTheDocument();
    expect(getByText('Ask from your Library')).toBeInTheDocument();
    expect(getByText('Summarize a note')).toBeInTheDocument();
    expect(getByText('Plan from your notes')).toBeInTheDocument();
    expect(queryByRole('button', { name: /Ask from your Library/ })).not.toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: 'Add sample notes' }));
    expect(addMutate).toHaveBeenCalledTimes(1);
  });

  it('sends a starter prompt and offers removal when only sample notes exist', () => {
    mockStatus.mockReturnValue({
      data: { sampleCount: 4, ownNoteCount: 0 },
      isLoading: false,
      isError: false,
    });
    const { getByText, getByRole } = render(<GuidedEmptyState />);

    expect(getByText('Try your sample Library')).toBeInTheDocument();
    fireEvent.click(getByRole('button', { name: /Ask from your Library/ }));
    expect(submitMessage).toHaveBeenCalledWith({
      text: 'Search my Library: when does the Harbor Bakery website launch, and what is the budget?',
    });

    fireEvent.click(getByRole('button', { name: 'Remove sample notes' }));
    expect(removeMutate).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for a user with their own notes and no samples', () => {
    mockStatus.mockReturnValue({
      data: { sampleCount: 0, ownNoteCount: 12 },
      isLoading: false,
      isError: false,
    });
    const { container } = render(<GuidedEmptyState />);

    expect(container).toBeEmptyDOMElement();
  });

  it('keeps a small remove row when samples sit beside own notes', () => {
    mockStatus.mockReturnValue({
      data: { sampleCount: 4, ownNoteCount: 12 },
      isLoading: false,
      isError: false,
    });
    const { getByText, getByRole, queryByText } = render(<GuidedEmptyState />);

    expect(getByText('Sample notes are in your Library.')).toBeInTheDocument();
    expect(queryByText('Try your sample Library')).not.toBeInTheDocument();
    fireEvent.click(getByRole('button', { name: 'Remove sample notes' }));
    expect(removeMutate).toHaveBeenCalledTimes(1);
  });

  it('renders nothing while loading or after an error', () => {
    mockStatus.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const loading = render(<GuidedEmptyState />);
    expect(loading.container).toBeEmptyDOMElement();

    mockStatus.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    const errored = render(<GuidedEmptyState />);
    expect(errored.container).toBeEmptyDOMElement();
  });
});
