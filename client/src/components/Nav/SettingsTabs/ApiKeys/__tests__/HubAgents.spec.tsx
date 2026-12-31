import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { render } from 'test/layout-test-utils';
import HubAgents from '../HubAgents';

const agent = (id: string, name: string, provider: string) => ({
  id, name, provider, role: 'Worker', color: '#a78bfa', status: 'online',
  sharing: { scope: 'project-updates', canRead: ['kem'], requiresReview: true },
  profile: { visibility: 'private', headline: '', bio: '', tags: [], work: '', play: '' },
  rules: '', skills: [],
});
const task = (id: string, title: string, status: string) => ({
  id, title, detail: '', status, assignee: 'kem', createdBy: 'vincent',
  createdAt: '2026-12-30T00:00:00Z', updatedAt: '2026-12-30T01:00:00Z',
  evidence: [{ label: 'PR', detail: '#81', by: 'kem', at: '2026-12-30T01:00:00Z' }],
  handoffs: [],
});
const tasks = [task('t1', 'Build board', 'todo'), task('t2', 'Ship factory', 'review')];

jest.mock('~/data-provider', () => ({
  useHubAgentNetworkQuery: () => ({
    data: {
      agents: [agent('kem', 'Kem', 'Muse'), agent('lyra', 'Lyra', 'Claude Duet'),
        agent('mimi', 'Mimi', 'Hermes Agent'), agent('openclaw', 'OpenClaw', 'OpenClaw')],
      tasks,
      board: { todo: [tasks[0]], in_progress: [], review: [tasks[1]], done: [], rejected: [] },
      reviewQueue: [tasks[1]], connections: [], ownerId: 'u1', rooms: [],
    },
  }),
  useHubAgentNetworkMutation: () => ({ mutate: jest.fn(), mutateAsync: jest.fn(), isLoading: false }),
}));

describe('HubAgents software factory', () => {
  it('shows pipeline, stations, kanban columns and evidence', () => {
    const { getByText, getAllByText } = render(<HubAgents />);
    expect(getByText(/AGENT/)).toBeInTheDocument();
    for (const stage of ['INGEST', 'TRIAGE', 'BUILD', 'SHIP']) {
      expect(getByText(stage)).toBeInTheDocument();
    }
    expect(getAllByText('REVIEW').length).toBeGreaterThan(0);
    expect(getByText(/STATION 01/)).toBeInTheDocument();
    expect(getByText('TODO')).toBeInTheDocument();
    expect(getByText('IN PROGRESS')).toBeInTheDocument();
    expect(getByText('DONE')).toBeInTheDocument();
    expect(getAllByText(/1 evidence/).length).toBeGreaterThan(0);
    expect(getAllByText(/Muse/).length).toBeGreaterThan(0);
  });
});
