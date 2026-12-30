import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { render, fireEvent } from 'test/layout-test-utils';
import type { THubNote } from 'librechat-data-provider';
import HubDashboard from '../HubDashboard';

jest.mock('~/data-provider', () => ({
  useHubAgentNetworkQuery: () => ({
    data: {
      agents: [{ id: 'kem', name: 'Kem', status: 'online' }],
      tasks: [{ id: 't1', title: 'Ship dashboard', assignee: 'kem', status: 'in_progress', updatedAt: '2026-12-30T00:00:00Z' }],
    },
  }),
  useHubNotebooksQuery: () => ({ data: { notebooks: [{ topic: 'Boetha', noteCount: 3 }] } }),
}));

const note = (title: string, back: string[] = []): THubNote => ({
  id: title, title, text: `Body of ${title}`, source: 'muse', category: 'Boetha',
  createdAt: '2026-12-29T00:00:00Z',
  links: { outgoing: [], backlinks: back, unresolved: [] },
});

describe('HubDashboard Neon Dusk', () => {
  it('shows real stats, panels, featured controls and ticker', () => {
    const { getByText, getByLabelText, getAllByText } = render(
      <HubDashboard notes={[note('Alpha', ['Beta']), note('Beta')]} syncSources={[]}
        threadCount={0} isLoading={false} isError={false}
        onOpenReview={jest.fn()} onOpenGraph={jest.fn()} />,
    );
    expect(getByText(/MINDFERRY/)).toBeInTheDocument();
    expect(getByText('VAULT')).toBeInTheDocument();
    expect(getByText('GRAPH HEALTH')).toBeInTheDocument();
    expect(getAllByText('Kem').length).toBeGreaterThan(0);
    expect(getAllByText(/Ship dashboard/).length).toBeGreaterThan(0);
    fireEvent.click(getByLabelText(/Next featured/i));
    fireEvent.click(getByText(/Pause/i));
    expect(getByText(/Resume/i)).toBeInTheDocument();
    fireEvent.change(getByLabelText(/Glow/i), { target: { value: '20' } });
  });
});
