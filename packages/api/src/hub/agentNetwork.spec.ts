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
  it('seeds Kem, Lyra, Mimi and OpenClaw with own identities and rules', () => {
    expect(DEFAULT_AGENTS.map((a) => a.id)).toEqual(['kem', 'lyra', 'mimi', 'openclaw']);
    for (const a of DEFAULT_AGENTS) {
      expect(a.name).toBeTruthy(); expect(a.role).toBeTruthy();
      expect(a.sharing.requiresReview).toBe(true);
    }
  });
  it('sharing: scope none shares nothing, canRead gates the rest', () => {
    const [kem, lyra, mimi] = DEFAULT_AGENTS;
    expect(DEFAULT_AGENTS[2]).toMatchObject({ name: 'Mimi', provider: 'Hermes Agent' });
    expect(canShareWith(kem, mimi)).toBe(true);
    expect(canShareWith(mimi, lyra)).toBe(true);
    expect(canShareWith({ ...mimi, sharing: { ...mimi.sharing, scope: 'none' as const } }, lyra)).toBe(false);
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
    expect((out.body as { task: AgentTask }).task.assignee).toBe('mimi');
    expect((out.body as { task: AgentTask }).task.handoffs).toEqual([expect.objectContaining({ to: 'mimi' })]);
    ({ out, r } = res());
    await createHubAgentNetworkHandler({ methods })(req(), r);
    const net = out.body as { agents: unknown[]; reviewQueue: AgentTask[] };
    expect(net.agents).toHaveLength(4); expect(net.reviewQueue).toHaveLength(1);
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

import {
  createHubAgentCallbackHandler, createHubAgentConnectHandler,
  createHubAgentInviteHandler, createHubDispatchAgentTaskHandler,
  createHubDispatchQueueHandler, createHubPublicAgentHandler,
  publicProfileOf, webhookUrlFor,
} from './agentNetwork';

describe('dispatch, public profiles, invite connect', () => {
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
  const req = (body: unknown = {}, params: Record<string, string> = {}, query: Record<string, string> = {}) =>
    ({ user: { id: 'u1' }, config: { contextHub: { enabled: true } }, body, params, query, headers: {} } as never);
  function res() {
    const out: { status: number; body: any } = { status: 0, body: undefined };
    const r = { status: (s: number) => { out.status = s; return r; }, json: (b: unknown) => { out.body = b; return r; } };
    return { out, r: r as never };
  }
  async function makeTask(methods: never, assignee = 'mimi') {
    const { out, r } = res();
    await createHubCreateAgentTaskHandler({ methods })(req({ title: 'Run backup', assignee }), r);
    return out.body.task.id as string;
  }

  it('webhook env mapping', () => {
    expect(webhookUrlFor('mimi', { HERMES_WEBHOOK_URL: 'https://x/h' })).toBe('https://x/h');
    expect(webhookUrlFor('hermes', { MIMI_WEBHOOK_URL: 'https://x/m' })).toBe('https://x/m');
    expect(webhookUrlFor('openclaw', {})).toBeUndefined();
    expect(webhookUrlFor('kem', { AGENT_WEBHOOK_KEM_URL: 'ftp://x' })).toBeUndefined();
  });

  it('dispatch without webhook queues; callback with token lands in review', async () => {
    const { methods } = fakeStore();
    const id = await makeTask(methods);
    let { out, r } = res();
    await createHubDispatchAgentTaskHandler({ methods, env: {} })(req({}, { id }), r);
    expect(out.status).toBe(200);
    expect(out.body.dispatch.status).toBe('queued');
    expect(out.body.task.status).toBe('in_progress');
    expect(JSON.stringify(out.body.task)).not.toContain('callbackTokenHash');
    const token = out.body.callbackToken as string;
    ({ out, r } = res());
    await createHubDispatchQueueHandler({ methods })(req(), r);
    expect(out.body.queue).toHaveLength(1);
    ({ out, r } = res());
    await createHubAgentCallbackHandler({ methods })(
      req({ token: 'u1.' + id + '.wrong', result: 'x' }, { id }), r);
    expect(out.status).toBe(401);
    ({ out, r } = res());
    await createHubAgentCallbackHandler({ methods })(
      req({ token, result: 'backup done', evidence: { label: 'log', detail: 'exit 0' } }, { id }), r);
    expect(out.status).toBe(200);
    expect(out.body.task.status).toBe('review');
    expect(out.body.task.dispatch.status).toBe('completed');
    expect(out.body.task.evidence).toHaveLength(1);
    ({ out, r } = res());
    await createHubAgentCallbackHandler({ methods })(req({ token, result: 'again' }, { id }), r);
    expect(out.status).toBe(409);
  });

  it('dispatch with webhook sends task plus callback token', async () => {
    const { methods } = fakeStore();
    const id = await makeTask(methods, 'openclaw');
    const calls: Array<{ url: string; body: string }> = [];
    const { out, r } = res();
    await createHubDispatchAgentTaskHandler({ methods,
      env: { OPENCLAW_WEBHOOK_URL: 'https://vps.example/hook' },
      fetchFn: async (url, init) => { calls.push({ url, body: init.body }); return { ok: true, status: 200 }; },
    })(req({}, { id }), r);
    expect(out.body.dispatch.status).toBe('sent');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body).callback.token).toBe(out.body.callbackToken);
  });

  it('public profile hides private and scope-none agents, exposes no rules', async () => {
    const { methods } = fakeStore();
    let { out, r } = res();
    await createHubPublicAgentHandler({ methods })(req({}, { id: 'kem' }), r);
    expect(out.status).toBe(200);
    expect(out.body.profile.headline).toBeTruthy();
    expect(out.body.profile.sharing).toBeUndefined();
    ({ out, r } = res());
    await createHubPublicAgentHandler({ methods })(req({}, { id: 'hermes' }), r);
    expect(out.status).toBe(200);
    expect(out.body.profile).toMatchObject({ id: 'mimi', name: 'Mimi', provider: 'Hermes Agent' });
    const lyra = DEFAULT_AGENTS.find((a) => a.id === 'lyra')!;
    expect(publicProfileOf({ ...lyra, sharing: { ...lyra.sharing, scope: 'none' } })).toBeUndefined();
  });

  it('invite connect creates one connection, token single use', async () => {
    const { methods } = fakeStore();
    let { out, r } = res();
    await createHubAgentInviteHandler({ methods })(req({}, { id: 'nobody' }), r);
    expect(out.status).toBe(404);
    ({ out, r } = res());
    await createHubAgentInviteHandler({ methods })(req({}, { id: 'kem' }), r);
    expect(out.status).toBe(201);
    const token = out.body.token as string;
    ({ out, r } = res());
    await createHubAgentConnectHandler({ methods })(
      req({ name: 'Ted', agent: 'Teddy', note: 'work and play' }, { token }), r);
    expect(out.status).toBe(201);
    expect(out.body.connection.name).toBe('Ted');
    expect(out.body.profile.connections).toBe(1);
    ({ out, r } = res());
    await createHubAgentConnectHandler({ methods })(req({ name: 'Ted' }, { token }), r);
    expect(out.status).toBe(409);
    ({ out, r } = res());
    await createHubAgentNetworkHandler({ methods })(req(), r);
    expect(out.body.connections).toHaveLength(1);
    expect(out.body.ownerId).toBe('u1');
  });
});
