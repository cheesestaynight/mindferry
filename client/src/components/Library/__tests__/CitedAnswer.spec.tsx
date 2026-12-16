import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TLibraryCitedAnswer } from 'librechat-data-provider';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, vars?: Record<string, unknown>) =>
    vars ? `${key}:${Object.values(vars).join(',')}` : key,
}));

import CitedAnswer from '../CitedAnswer';

const result: TLibraryCitedAnswer = {
  answer: 'Memory decays on a curve [1], and spacing beats cramming [2].',
  grounding: 'library',
  retrievedCount: 2,
  citations: [
    {
      index: 1,
      kind: 'document',
      id: 'doc-1',
      title: 'About memory',
      source: 'example.test',
      date: '2026-11-02T00:00:00.000Z',
      excerpt: 'Memory decays on a forgetting curve.',
    },
    {
      index: 2,
      kind: 'note',
      id: 'note-1',
      title: 'Spacing research',
      source: 'muse',
      category: 'learning',
      date: '2026-12-01T00:00:00.000Z',
      excerpt: 'Spacing reviews beats cramming for long-term memory retention.',
    },
  ],
};

const renderAnswer = (value: TLibraryCitedAnswer) =>
  render(<CitedAnswer result={value} />, { wrapper: MemoryRouter });

describe('CitedAnswer', () => {
  it('renders inline chips, the grounding label, and the sources panel', () => {
    renderAnswer(result);
    expect(screen.getByTestId('library-cited-grounding')).toHaveTextContent(
      'com_library_cited_grounding_library',
    );
    expect(screen.getByTestId('library-citation-chip-1')).toBeInTheDocument();
    expect(screen.getByTestId('library-citation-chip-2')).toBeInTheDocument();
    expect(screen.getByTestId('library-citation-source-2')).toHaveTextContent(
      'muse · learning · 2026-12-01',
    );
  });

  it('opens the exact excerpt and the document link from a chip', () => {
    renderAnswer(result);
    fireEvent.click(screen.getByTestId('library-citation-chip-1'));
    expect(screen.getByText('Memory decays on a forgetting curve.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'com_library_cited_open' })).toHaveAttribute(
      'href',
      '/library/doc-1',
    );
  });

  it('labels general knowledge honestly and shows no sources panel', () => {
    renderAnswer({
      answer: 'Paris is the capital of France.',
      grounding: 'general',
      retrievedCount: 0,
      citations: [],
    });
    expect(screen.getByTestId('library-cited-grounding')).toHaveTextContent(
      'com_library_cited_grounding_general',
    );
    expect(screen.queryByTestId('library-citation-source-1')).not.toBeInTheDocument();
  });

  it('labels an ungrounded answer as no source found', () => {
    renderAnswer({ answer: 'Trust me.', grounding: 'no_source', retrievedCount: 3, citations: [] });
    expect(screen.getByTestId('library-cited-grounding')).toHaveTextContent(
      'com_library_cited_grounding_no_source',
    );
  });
});
