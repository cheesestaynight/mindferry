import type { THubNote } from 'librechat-data-provider';
import { dashboardStats } from '../dashboardStats';

const note = (p: Partial<THubNote>): THubNote => ({
  id: p.title ?? 'x',
  title: 'x',
  text: '',
  createdAt: new Date().toISOString(),
  ...p,
});

describe('dashboardStats', () => {
  it('rolls up wiki, links, orphans, contested from real notes', () => {
    const s = dashboardStats(
      [
        note({
          title: 'A',
          source: 'muse',
          links: { outgoing: ['B'], backlinks: [], unresolved: ['Ghost'] },
        }),
        note({
          title: 'B',
          source: 'muse',
          links: { outgoing: [], backlinks: ['A'], unresolved: [] },
        }),
        note({ title: 'C', source: 'agent-ops' }),
        note({ title: 'D', status: 'proposed' }),
        note({ title: 'E', source: 'agent-network', status: 'proposed' }),
      ],
      [],
      10,
    );
    expect(s.wiki).toBe(3);
    expect(s.raw).toBe(14);
    expect(s.links).toBe(1);
    expect(s.unresolved).toBe(1);
    expect(s.orphans).toBe(1);
    expect(s.contested).toBe(1);
    expect(s.lintIssues).toBe(3);
    expect(s.topCited[0]).toEqual({ title: 'B', cites: 1 });
    expect(s.sources[0].name).toBe('muse');
  });
  it('empty wiki is healthy', () => {
    expect(dashboardStats([], [], 0).health).toBe(100);
  });
  it('shows at most two proposals among the cards, then the most linked notes', () => {
    const linked = { outgoing: ['A'], backlinks: ['B'], unresolved: [] };
    const { hubs } = dashboardStats(
      [
        note({ title: 'Plain' }),
        note({ title: 'Linked', links: linked }),
        ...['P1', 'P2', 'P3'].map((title) => note({ title, status: 'proposed' })),
      ],
      [],
      0,
    );
    expect(hubs.map((hub) => hub.note.title)).toEqual(['P1', 'P2', 'Linked', 'Plain']);
  });
  it('does not claim a source is healthy when the server has not said so', () => {
    expect(dashboardStats([note({ source: 'muse' })], [], 0).sources[0].health).toBe('unknown');
  });
});
