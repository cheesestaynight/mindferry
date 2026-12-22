import {
  DEFAULT_AGENTS, applyReview, applyTaskPatch, boardColumns, canShareWith,
  createHubAgentNetworkHandler, createHubCreateAgentTaskHandler,
  createHubReviewAgentTaskHandler, createHubUpdateAgentTaskHandler, reviewQueue,
} from './agentNetwork';
import type { AgentTask } from './agentNetwork';

const task = (patch: Partial<AgentTask> = {}): AgentTask => ({
  id: 't1', title: 'Ship it', detail: '', status: 'todo', assignee: 'kem',
  createdBy: 'vincent', createdAt: '2026-12-22T00:00:00Z', updatedAt: '2026-12-22T00:00:00Z',
  evidence: [], handoffs: [], ...patch,
});

describe('agent network defaults', () => {
  it('seeds Kem, Duet, Hermes, OpenClaw and Lyra with own identities and rules', () => {
    expect(DEFAULT_AGENTS.map((a) => a.id)).toEqual(['kem', 'duet', 'hermes', 'openclaw', 'lyra']);
    for (const a of DEFAULT_AGENTS) {
      expect(a.name).toBeTruthy(); expect(a.role).toBeTruthy();
      expect(a.sharing.requiresReview).toBe(true);
    }
  });
  it('sharing: scope none shares nothing, canRead gates the rest', () => {
    const [kem, , hermes, , lyra] = DEFAULT_AGENTS;
    expect(canShareWith(lyra, kem)).toBe(false);
    expect(canShareWith(kem, hermes)).toBe(true);
    expect(canShareWith(hermes, lyra)).toBe(false);
    expect(canShareWith(kem, kem)).toBe(true);
  });
});

describe('task board logic', () => {
  it('handoff records from/to and starts the task', () => {
    const next = applyTaskPatch(task(), { assignee: 'duet', handoffNote: 'needs code' });
    expect(next.assignee).toBe('duet'); expect(next.status).toBe('in_progress');
    expect(next.handoffs).toEqual([expect.objectContaining({ from: 'kem', to: 'duet', note: 'needs code' })]);
  });
  it('evidence and result attach to the task', () => {
    const next = applyTaskPatch(task({ status: 'in_progress' }), {
      status: 'review', result: 'Done, PR merged',
      evidence: { label: 'Tests', detail: '12/12 pass', by: 'kem' },
    });
    expect(next.status).toBe('review'); expect(next.result).toContain('merged');
    expect(next.evidence[0]).toEqual(expect.objectContaining({ label: 'Tests', by: 'kem' }));
  });
  it('review queue holds only review tasks; approve and reject settle them', () => {
    const rows = [task(), task({ id: 't2', status: 'review' }), task({ id: 't3', status: 'done' })];
    expect(reviewQueue(rows).map((t) => t.id)).toEqual(['t2']);
    expect(boardColumns(rows).todo).toHaveLength(1);
    expect(applyReview(rows[1], 'approve').status).toBe('done');
    expect(applyReview(rows[1], 'reject').status).toBe('rejected');
    expect(() => applyReview(rows[0], 'approve')).toThrow('not_in_review');
  });
});

describe('handlers over hub notes', () => {
  function fakeStore() {
    const notes: Array<{ id: string; title: string; text: string; source?: string; category?: string }> = [];
    let seq = 0;
    const methods = {
      listHubNotes: async () => notes,
      appendHubNote: async (_u: string, n: { title: string; text: string; source?: string; category?: string }) => {
        const note = { ...n, id: `n${++seq}` }; notes.push(note); return note;
      },
      updateHubNote: async (_u: string, id: string, patch: { title?: string; text?: string }) => {
        const note = notes.find((n) => n.id === id); if (!note) return null;
        Object.assign(note, patch); return note;
      },
    };
    return { notes, methods: methods as never };
  }
  const req = (body: unknown = {}, params: Record<string, string> = {}) =>
    ({ user: { id: 'u1' }, config: { contextHub: { enabled: true } }, body, params } as never);
  function res() {
    const out: { status: number; body: unknown } = { status: 0, body: undefined };
    const r = { status: (s: number) => { out.status = s; return r; }, json: (b: unknown) => { out.body = b; return r; } };
    return { out, r: r as never };
  }
  it('create, hand off with evidence, review approve, all persisted in notes', async () => {
    const { methods, notes } = fakeStore();
    let { out, r } = res();
    await createHubCreateAgentTaskHandler({ methods })(req({ title: 'Build X', assignee: 'kem' }), r);
    expect(out.status).toBe(201);
    const id = (out.body as { task: AgentTask }).task.id;
    ({ out, r } = res());
    await createHubUpdateAgentTaskHandler({ methods })(
      req({ assignee: 'hermes', status: 'review', result: 'ran on VPS', evidence: { label: 'log', detail: 'exit 0' } }, { id }), r);
    expect((out.body as { task: AgentTask }).task.handoffs).toHaveLength(1);
    ({ out, r } = res());
    await createHubAgentNetworkHandler({ methods })(req(), r);
    const net = out.body as { agents: unknown[]; reviewQueue: AgentTask[] };
    expect(net.agents).toHaveLength(5); expect(net.reviewQueue).toHaveLength(1);
    ({ out, r } = res());
    await createHubReviewAgentTaskHandler({ methods })(req({ decision: 'approve' }, { id }), r);
    expect((out.body as { task: AgentTask }).task.status).toBe('done');
    expect(notes.every((n) => n.source === 'agent-network')).toBe(true);
  });
  it('rejects unknown assignee and review outside the queue', async () => {
    const { methods } = fakeStore();
    let { out, r } = res();
    await createHubCreateAgentTaskHandler({ methods })(req({ title: 'X', assignee: 'nobody' }), r);
    expect(out.status).toBe(400);
    ({ out, r } = res());
    await createHubCreateAgentTaskHandler({ methods })(req({ title: 'X', assignee: 'kem' }), r);
    const id = (out.body as { task: AgentTask }).task.id;
    ({ out, r } = res());
    await createHubReviewAgentTaskHandler({ methods })(req({ decision: 'approve' }, { id }), r);
    expect(out.status).toBe(409);
  });
});
