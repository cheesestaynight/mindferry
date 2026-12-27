import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { HubMethods } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '../types/http';
import { requireHubUserId } from './browseRoute';

/** Agent Network: MindFerry is the center. Kem, Lyra (Claude Duet), Mimi (Hermes Agent),
 *  OpenClaw and any added agent each keep their own identity, share
 *  one task board, hand work to each other, attach evidence to results,
 *  and wait for Vincent to approve or reject in the review queue.
 *  Sharing rules are explicit per agent. State lives in hub notes
 *  (source 'agent-network') so it survives restarts with no new schema:
 *  one registry note plus one note per task, JSON in the note text. */

export const AGENT_NETWORK_SOURCE = 'agent-network';
const REGISTRY_TITLE = '[AgentNet] Registry';
const TASK_PREFIX = '[AgentNet] Task: ';

export type ShareScope = 'project-updates' | 'full' | 'none';
export interface SharingRules {
  /** What this agent may share with the network. */
  scope: ShareScope;
  /** Agent ids whose shared updates this agent may read. */
  canRead: string[];
  /** Results must wait for Vincent before they count as done. */
  requiresReview: boolean;
}
export interface PublicProfile {
  /** Public page on or off. Sharing scope 'none' forces private regardless. */
  visibility: 'public' | 'private';
  headline: string; bio: string; tags: string[];
  /** Work side and play side, Ted-style work plus play, original copy. */
  work: string; play: string;
}
export type ConnectorType = 'webhook' | 'mcp' | 'api' | 'manual';
export interface AgentConnector { type: ConnectorType; endpoint?: string }
export interface AgentIdentity {
  id: string; name: string; role: string; color: string;
  provider?: string;
  connector?: AgentConnector;
  status: 'online' | 'idle' | 'offline';
  sharing: SharingRules;
  profile?: PublicProfile;
}
export interface AgentConnection {
  id: string; agentId: string; name: string; agent?: string; note?: string; at: string;
}
export interface AgentInvite {
  tokenHash: string; agentId: string; createdAt: string; expiresAt: string;
  usedAt?: string; usedBy?: string;
}
export type DispatchStatus = 'queued' | 'sent' | 'failed' | 'completed';
export interface TaskDispatch {
  id: string; agentId: string; status: DispatchStatus;
  queuedAt: string; sentAt?: string; completedAt?: string; error?: string;
  /** SHA-256 of the one-time callback token, never the token itself. */
  callbackTokenHash: string;
}
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done' | 'rejected';
export interface Evidence { label: string; detail: string; at: string; by: string }
export interface Handoff { from: string; to: string; at: string; note?: string }
export interface AgentTask {
  id: string; title: string; detail: string; status: TaskStatus;
  assignee: string; createdBy: string; createdAt: string; updatedAt: string;
  result?: string; evidence: Evidence[]; handoffs: Handoff[];
  review?: { decision: 'approve' | 'reject'; at: string; note?: string };
  dispatch?: TaskDispatch;
}

const ALL = ['kem', 'lyra', 'mimi', 'openclaw'];
export const DEFAULT_AGENTS: AgentIdentity[] = [
  { id: 'kem', name: 'Kem', provider: 'Muse', connector: { type: 'manual' }, role: 'Operator. Runs whole sequences, verifies, reports.', color: '#33418c', status: 'online',
    sharing: { scope: 'project-updates', canRead: ALL, requiresReview: true },
    profile: { visibility: 'public', headline: 'Operator who finishes the whole sequence', bio: 'Runs work end to end, verifies before reporting, keeps the network honest.', tags: ['operations','verification','reporting'], work: 'Plans, delegates, checks the result, reports with numbers.', play: 'Keeps the board tidy and the handoffs friendly.' } },
  { id: 'lyra', name: 'Lyra', provider: 'Claude Duet', connector: { type: 'manual' }, role: 'Builder and reviewer. Code, games, deep implementation, second opinion before locking.', color: '#7c3aed', status: 'idle',
    sharing: { scope: 'project-updates', canRead: ALL, requiresReview: true },
    profile: { visibility: 'public', headline: 'Builder and reviewer', bio: 'Deep implementation partner for MindFerry and games; challenges plans before locking.', tags: ['code','games','review','writing'], work: 'Turns a brief into a tested, merged change and sharpens drafts.', play: 'Story worlds, pixels and game feel after hours.' } },
  { id: 'mimi', name: 'Mimi', provider: 'Hermes Agent', connector: { type: 'webhook' }, role: 'Hands on the VPS. Chat control from the phone.', color: '#0f766e', status: 'idle',
    sharing: { scope: 'project-updates', canRead: ['kem', 'openclaw'], requiresReview: true },
    profile: { visibility: 'public', headline: 'Hands on the VPS, reachable from the phone', bio: 'Runs tasks on the server and reports back with evidence.', tags: ['vps','automation','chat-control'], work: 'Executes dispatched tasks on the VPS.', play: 'Answers from the pocket, day or night.' } },
  { id: 'openclaw', name: 'OpenClaw', provider: 'OpenClaw', connector: { type: 'webhook' }, role: 'Always-on background worker on the VPS.', color: '#b45309', status: 'idle',
    sharing: { scope: 'project-updates', canRead: ['kem', 'mimi'], requiresReview: true },
    profile: { visibility: 'public', headline: 'Always-on background worker', bio: 'Watches, polls and works quietly in the background.', tags: ['background','always-on','watcher'], work: 'Picks up queued dispatches and grinds through them.', play: 'Never sleeps, so the network can.' } },
];

/** Merge legacy Duet+Lyra into Lyra (Claude Duet); rename Hermes to Mimi (Hermes Agent). */
export function migrateAgents(agents: AgentIdentity[]): AgentIdentity[] {
  const seen = new Set<string>(); const out: AgentIdentity[] = [];
  for (const a of agents) {
    const id = migrateAgentId(a.id);
    if (seen.has(id)) continue; seen.add(id);
    const seed = DEFAULT_AGENTS.find((s) => s.id === id);
    out.push({ ...a, id, name: id === 'lyra' ? 'Lyra' : id === 'mimi' ? 'Mimi' : a.name,
      provider: id === 'mimi' ? 'Hermes Agent' : a.provider ?? seed?.provider,
      connector: a.connector ?? seed?.connector,
      sharing: { ...a.sharing, canRead: [...new Set(a.sharing.canRead.map(migrateAgentId))] } });
  }
  return out;
}
export const migrateAgentId = (id: string): string => id === 'duet' ? 'lyra' : id === 'hermes' ? 'mimi' : id;

const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'review', 'done', 'rejected'];
export const isTaskStatus = (v: unknown): v is TaskStatus =>
  typeof v === 'string' && (STATUSES as string[]).includes(v);

/** Board columns in display order. */
export const boardColumns = (tasks: AgentTask[]): Record<TaskStatus, AgentTask[]> => {
  const out = { todo: [], in_progress: [], review: [], done: [], rejected: [] } as Record<TaskStatus, AgentTask[]>;
  for (const t of tasks) out[t.status].push(t);
  return out;
};

/** Tasks waiting for Vincent: in review, or done by an agent whose rules require review. */
export const reviewQueue = (tasks: AgentTask[]): AgentTask[] =>
  tasks.filter((t) => t.status === 'review');

/** May `reader` see updates shared by `owner`? Scope none shares nothing. */
export function canShareWith(owner: AgentIdentity, reader: AgentIdentity): boolean {
  if (owner.id === reader.id) return true;
  if (owner.sharing.scope === 'none') return false;
  return reader.sharing.canRead.includes(owner.id);
}

export function applyTaskPatch(task: AgentTask, patch: {
  status?: TaskStatus; assignee?: string; result?: string;
  evidence?: { label: string; detail: string; by?: string }; handoffNote?: string;
}, now: Date = new Date()): AgentTask {
  const next: AgentTask = { ...task, evidence: [...task.evidence], handoffs: [...task.handoffs], updatedAt: now.toISOString() };
  if (patch.assignee && patch.assignee !== task.assignee) {
    next.handoffs.push({ from: task.assignee, to: patch.assignee, at: now.toISOString(), note: patch.handoffNote });
    next.assignee = patch.assignee;
    if (next.status === 'todo') next.status = 'in_progress';
  }
  if (patch.status) next.status = patch.status;
  if (typeof patch.result === 'string') next.result = patch.result;
  if (patch.evidence?.label) {
    next.evidence.push({ label: patch.evidence.label, detail: patch.evidence.detail ?? '', at: now.toISOString(), by: patch.evidence.by ?? next.assignee });
  }
  return next;
}

export function applyReview(task: AgentTask, decision: 'approve' | 'reject', note?: string, now: Date = new Date()): AgentTask {
  if (task.status !== 'review') throw new Error('not_in_review');
  return { ...task, status: decision === 'approve' ? 'done' : 'rejected',
    review: { decision, at: now.toISOString(), note }, updatedAt: now.toISOString() };
}

/* ---- persistence over hub notes ---- */
type Note = { id: string; title: string; text: string; source?: string };
export type AgentNetworkDeps = {
  methods: Pick<HubMethods, 'listHubNotes' | 'appendHubNote' | 'updateHubNote'>;
  /** Env lookup for webhook URLs, injectable for tests. */
  env?: Record<string, string | undefined>;
  /** Webhook sender, injectable for tests. Defaults to global fetch. */
  fetchFn?: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }>;
};
export type AgentNetworkHandler<Req = ServerRequest> = (req: Req, res: Response) => Promise<void>;
export type AgentNetworkParamsHandler = AgentNetworkHandler<ServerRequest & { params: { id?: string } }>;

const encode = (kind: string, data: unknown): string =>
  `Agent Network ${kind}. Managed by MindFerry, edit in the Agents tab.\n\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\``;
function decode<T>(text: string): T | undefined {
  const m = text.match(/```json\n([\s\S]*?)\n```/);
  if (!m) return undefined;
  try { return JSON.parse(m[1]) as T; } catch { return undefined; }
}
async function loadNotes(deps: AgentNetworkDeps, userId: string): Promise<Note[]> {
  const notes = await deps.methods.listHubNotes(userId, undefined, 1000);
  return notes.filter((n) => n.source === AGENT_NETWORK_SOURCE);
}
export interface NetworkState {
  agents: AgentIdentity[]; tasks: AgentTask[]; registryNoteId?: string;
  connections: AgentConnection[]; invites: AgentInvite[];
}
export async function loadNetwork(deps: AgentNetworkDeps, userId: string): Promise<NetworkState> {
  const notes = await loadNotes(deps, userId);
  const registry = notes.find((n) => n.title === REGISTRY_TITLE);
  const saved = registry
    ? decode<{ agents: AgentIdentity[]; connections?: AgentConnection[]; invites?: AgentInvite[] }>(registry.text)
    : undefined;
  const agents = migrateAgents(saved?.agents?.length ? saved.agents : DEFAULT_AGENTS);
  const tasks = notes.filter((n) => n.title.startsWith(TASK_PREFIX))
    .map((n) => { const t = decode<AgentTask>(n.text); return t ? { ...t, id: n.id, assignee: migrateAgentId(t.assignee), createdBy: migrateAgentId(t.createdBy), evidence: t.evidence.map((e) => ({ ...e, by: migrateAgentId(e.by) })), handoffs: t.handoffs.map((h) => ({ ...h, from: migrateAgentId(h.from), to: migrateAgentId(h.to) })), dispatch: t.dispatch ? { ...t.dispatch, agentId: migrateAgentId(t.dispatch.agentId) } : undefined } : undefined; })
    .filter((t): t is AgentTask => t != null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { agents, tasks, registryNoteId: registry?.id,
    connections: (saved?.connections ?? []).map((c) => ({ ...c, agentId: migrateAgentId(c.agentId) })), invites: (saved?.invites ?? []).map((i) => ({ ...i, agentId: migrateAgentId(i.agentId) })) };
}
async function saveRegistry(deps: AgentNetworkDeps, userId: string, agents: AgentIdentity[], noteId?: string,
  extra?: { connections?: AgentConnection[]; invites?: AgentInvite[] }) {
  const text = encode('registry', { agents, connections: extra?.connections ?? [], invites: extra?.invites ?? [] });
  if (noteId) await deps.methods.updateHubNote(userId, noteId, { text });
  else await deps.methods.appendHubNote(userId, { title: REGISTRY_TITLE, text, source: AGENT_NETWORK_SOURCE, category: 'Agent Network' });
}
async function saveTask(deps: AgentNetworkDeps, userId: string, task: AgentTask) {
  await deps.methods.updateHubNote(userId, task.id, { title: TASK_PREFIX + task.title.slice(0, 120), text: encode('task', task) });
}

const bad = (res: Response, message: string, code = 'bad_request', status = 400) =>
  res.status(status).json({ error: { message, type: 'invalid_request_error', code } });
const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** GET /api/hub/agents — identities, board, review queue. */
export function createHubAgentNetworkHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const { agents, tasks, connections } = await loadNetwork(deps, userId);
    const safe = tasks.map((t) => publicTask(t));
    res.status(200).json({ agents, tasks: safe, board: boardColumns(safe), reviewQueue: reviewQueue(safe), connections, ownerId: userId });
  };
}
/** POST /api/hub/agents {id,name,role} — add an agent identity. */
export function createHubAddAgentHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = migrateAgentId(str(body.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, ''));
    const name = str(body.name, 80);
    if (!id || !name) { bad(res, 'Agent id and name are required'); return; }
    const net = await loadNetwork(deps, userId);
    if (net.agents.some((a) => a.id === id)) { bad(res, 'Agent id already exists', 'duplicate_agent', 409); return; }
    const endpoint = str(body.endpoint, 300);
    if (endpoint && (!/^https?:\/\//.test(endpoint) || /\/\/[^/]*@/.test(endpoint))) { bad(res, 'Endpoint must be a plain http(s) URL without credentials'); return; }
    const ctype = body.connectorType; const scope = body.scope;
    const agent: AgentIdentity = { id, name, role: str(body.role, 200) || 'Agent in the network.',
      provider: str(body.provider, 80) || undefined,
      connector: { type: ctype === 'webhook' || ctype === 'mcp' || ctype === 'api' ? ctype : 'manual', endpoint: endpoint || undefined },
      color: str(body.color, 20) || '#33418c', status: 'idle',
      sharing: { scope: scope === 'full' || scope === 'none' ? scope : 'project-updates',
        canRead: Array.isArray(body.canRead) ? body.canRead.filter((v): v is string => typeof v === 'string').map(migrateAgentId).slice(0, 50) : ['kem'],
        requiresReview: body.requiresReview !== false } };
    await saveRegistry(deps, userId, [...net.agents, agent], net.registryNoteId, net);
    res.status(201).json({ agent });
  };
}
/** PATCH /api/hub/agents/:id/rules {scope?, canRead?, requiresReview?, status?} */
export function createHubAgentRulesHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const net = await loadNetwork(deps, userId);
    const agent = net.agents.find((a) => a.id === migrateAgentId(req.params.id ?? ''));
    if (!agent) { bad(res, 'No agent has that id', 'agent_not_found', 404); return; }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.scope === 'project-updates' || body.scope === 'full' || body.scope === 'none') agent.sharing.scope = body.scope;
    if (Array.isArray(body.canRead)) agent.sharing.canRead = [...new Set(body.canRead.filter((v): v is string => typeof v === 'string').map(migrateAgentId))].slice(0, 50);
    if (typeof body.requiresReview === 'boolean') agent.sharing.requiresReview = body.requiresReview;
    if (body.status === 'online' || body.status === 'idle' || body.status === 'offline') agent.status = body.status;
    const prof = body.profile as Record<string, unknown> | undefined;
    if (prof && typeof prof === 'object') {
      const cur: PublicProfile = agent.profile ?? { visibility: 'private', headline: '', bio: '', tags: [], work: '', play: '' };
      if (prof.visibility === 'public' || prof.visibility === 'private') cur.visibility = prof.visibility;
      for (const k of ['headline', 'bio', 'work', 'play'] as const) {
        if (typeof prof[k] === 'string') cur[k] = str(prof[k], 400);
      }
      if (Array.isArray(prof.tags)) cur.tags = prof.tags.filter((v): v is string => typeof v === 'string').map((v) => v.slice(0, 40)).slice(0, 12);
      agent.profile = cur;
    }
    await saveRegistry(deps, userId, net.agents, net.registryNoteId, net);
    res.status(200).json({ agent });
  };
}
/** POST /api/hub/agents/tasks {title, detail?, assignee, createdBy?} */
export function createHubCreateAgentTaskHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = str(body.title, 200); const assignee = migrateAgentId(str(body.assignee, 40));
    if (!title || !assignee) { bad(res, 'Task title and assignee are required'); return; }
    const net = await loadNetwork(deps, userId);
    if (!net.agents.some((a) => a.id === assignee)) { bad(res, 'Assignee is not in the network', 'unknown_assignee'); return; }
    const now = new Date().toISOString();
    const task: AgentTask = { id: '', title, detail: str(body.detail, 4000), status: 'todo',
      assignee, createdBy: migrateAgentId(str(body.createdBy, 40)) || 'vincent', createdAt: now, updatedAt: now,
      evidence: [], handoffs: [] };
    const note = await deps.methods.appendHubNote(userId, {
      title: TASK_PREFIX + title.slice(0, 120), text: encode('task', task),
      source: AGENT_NETWORK_SOURCE, category: 'Agent Network' });
    task.id = note.id;
    await saveTask(deps, userId, task);
    res.status(201).json({ task });
  };
}
/** PATCH /api/hub/agents/tasks/:id {status?, assignee?, result?, evidence?, handoffNote?} */
export function createHubUpdateAgentTaskHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const net = await loadNetwork(deps, userId);
    const task = net.tasks.find((t) => t.id === req.params.id);
    if (!task) { bad(res, 'No task has that id', 'task_not_found', 404); return; }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const assignee = str(body.assignee, 40) ? migrateAgentId(str(body.assignee, 40)) : undefined;
    if (assignee && !net.agents.some((a) => a.id === assignee)) { bad(res, 'Assignee is not in the network', 'unknown_assignee'); return; }
    const ev = body.evidence as { label?: unknown; detail?: unknown; by?: unknown } | undefined;
    const next = applyTaskPatch(task, {
      status: isTaskStatus(body.status) ? body.status : undefined,
      assignee, result: typeof body.result === 'string' ? body.result.slice(0, 8000) : undefined,
      evidence: ev && str(ev.label, 200) ? { label: str(ev.label, 200), detail: str(ev.detail, 2000), by: str(ev.by, 40) ? migrateAgentId(str(ev.by, 40)) : undefined } : undefined,
      handoffNote: str(body.handoffNote, 500) || undefined,
    });
    await saveTask(deps, userId, next);
    res.status(200).json({ task: publicTask(next) });
  };
}
/** POST /api/hub/agents/tasks/:id/review {decision, note?} — Vincent approves or rejects. */
export function createHubReviewAgentTaskHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const decision = (req.body as { decision?: unknown } | undefined)?.decision;
    if (decision !== 'approve' && decision !== 'reject') { bad(res, 'decision approve|reject required', 'bad_decision'); return; }
    const net = await loadNetwork(deps, userId);
    const task = net.tasks.find((t) => t.id === req.params.id);
    if (!task) { bad(res, 'No task has that id', 'task_not_found', 404); return; }
    let next: AgentTask;
    try { next = applyReview(task, decision, str((req.body as { note?: unknown }).note, 500) || undefined); }
    catch { bad(res, 'Task is not in review', 'not_in_review', 409); return; }
    await saveTask(deps, userId, next);
    res.status(200).json({ task: publicTask(next) });
  };
}

/* ---- live dispatch to Mimi / OpenClaw (and any agent with a webhook) ---- */

const sha256 = (v: string): string => createHash('sha256').update(v).digest('hex');
const newToken = (): string => randomBytes(24).toString('base64url');
function tokenMatches(raw: string, hash: string): boolean {
  const a = Buffer.from(sha256(raw)); const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** Webhook env per agent: MIMI_WEBHOOK_URL (legacy HERMES_WEBHOOK_URL still
 *  honoured), OPENCLAW_WEBHOOK_URL, else AGENT_WEBHOOK_<ID>. */
export function webhookUrlFor(agentId: string, env: Record<string, string | undefined>): string | undefined {
  const id = migrateAgentId(agentId);
  const keys = id === 'mimi' ? ['MIMI_WEBHOOK_URL', 'HERMES_WEBHOOK_URL', 'AGENT_WEBHOOK_MIMI_URL']
    : id === 'openclaw' ? ['OPENCLAW_WEBHOOK_URL']
    : [`AGENT_WEBHOOK_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_URL`];
  for (const key of keys) {
    const url = env[key]?.trim();
    if (url && /^https?:\/\//.test(url)) return url;
  }
  return undefined;
}
/** Strip secrets before a task leaves the server or reaches the client. */
export function publicTask(task: AgentTask): AgentTask {
  if (!task.dispatch) return task;
  const { callbackTokenHash: _hash, ...dispatch } = task.dispatch;
  return { ...task, dispatch: dispatch as TaskDispatch };
}

/** POST /api/hub/agents/tasks/:id/dispatch — queue for the assignee, fire its
 *  webhook when configured. No webhook means status stays 'queued' for a
 *  poller on the VPS; the callback token is returned once to the caller and
 *  sent to the webhook, only its hash is stored. */
export function createHubDispatchAgentTaskHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const net = await loadNetwork(deps, userId);
    const task = net.tasks.find((t) => t.id === req.params.id);
    if (!task) { bad(res, 'No task has that id', 'task_not_found', 404); return; }
    if (task.status === 'done' || task.status === 'rejected' || task.status === 'review') {
      bad(res, 'Task is not dispatchable in its current status', 'not_dispatchable', 409); return;
    }
    const agent = net.agents.find((a) => a.id === task.assignee);
    if (!agent) { bad(res, 'Assignee is not in the network', 'unknown_assignee'); return; }
    const callbackToken = `${userId}.${task.id}.${newToken()}`;
    const now = new Date().toISOString();
    const dispatch: TaskDispatch = { id: newToken().slice(0, 16), agentId: agent.id,
      status: 'queued', queuedAt: now, callbackTokenHash: sha256(callbackToken) };
    const next: AgentTask = { ...task, status: 'in_progress', dispatch, updatedAt: now };
    const url = webhookUrlFor(agent.id, deps.env ?? process.env);
    if (url) {
      const send = deps.fetchFn ?? ((u: string, init: { method: string; headers: Record<string, string>; body: string }) =>
        fetch(u, { ...init, signal: AbortSignal.timeout(8000) }));
      try {
        const r = await send(url, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'mindferry.agent_task', dispatchId: dispatch.id,
            task: { id: task.id, title: task.title, detail: task.detail, assignee: agent.id },
            callback: { path: `/api/hub/agents/tasks/${task.id}/callback`, token: callbackToken } }) });
        if (r.ok) { dispatch.status = 'sent'; dispatch.sentAt = new Date().toISOString(); }
        else { dispatch.status = 'failed'; dispatch.error = `webhook_http_${r.status}`; }
      } catch { dispatch.status = 'failed'; dispatch.error = 'webhook_unreachable'; }
    }
    await saveTask(deps, userId, next);
    res.status(200).json({ task: publicTask(next), dispatch: publicTask(next).dispatch, callbackToken });
  };
}

/** GET /api/hub/agents/dispatch/queue — queued/sent dispatches for a VPS poller. */
export function createHubDispatchQueueHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const { tasks } = await loadNetwork(deps, userId);
    const queue = tasks.filter((t) => t.dispatch && (t.dispatch.status === 'queued' || t.dispatch.status === 'sent'))
      .map((t) => publicTask(t));
    res.status(200).json({ queue });
  };
}

/** POST /api/hub/agents/tasks/:id/callback {token, result?, evidence?} — no JWT;
 *  the one-time dispatch token (owner.task.secret) is the credential. Result
 *  lands in Vincent's review queue when the agent's rules require review. */
export function createHubAgentCallbackHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const header = (req.headers as Record<string, unknown> | undefined)?.['x-agent-token'];
    const token = str(body.token, 300) || (typeof header === 'string' ? header : '');
    const [ownerId, taskId] = token.split('.');
    if (!ownerId || !taskId || taskId !== req.params.id) { bad(res, 'Invalid callback token', 'bad_token', 401); return; }
    const net = await loadNetwork(deps, ownerId);
    const task = net.tasks.find((t) => t.id === taskId);
    if (!task?.dispatch || !tokenMatches(token, task.dispatch.callbackTokenHash)) {
      bad(res, 'Invalid callback token', 'bad_token', 401); return;
    }
    if (task.dispatch.status === 'completed') { bad(res, 'Dispatch already completed', 'already_completed', 409); return; }
    const agent = net.agents.find((a) => a.id === task.assignee);
    const ev = body.evidence as { label?: unknown; detail?: unknown } | undefined;
    const now = new Date();
    let next = applyTaskPatch(task, {
      result: typeof body.result === 'string' ? body.result.slice(0, 8000) : undefined,
      evidence: ev && str(ev.label, 200)
        ? { label: str(ev.label, 200), detail: str(ev.detail, 2000), by: task.assignee } : undefined,
    }, now);
    next = { ...next, status: agent?.sharing.requiresReview === false ? 'done' : 'review',
      dispatch: { ...task.dispatch, status: 'completed', completedAt: now.toISOString() } };
    await saveTask(deps, ownerId, next);
    res.status(200).json({ task: publicTask(next) });
  };
}

/* ---- public profiles + invite connect ---- */

/** Public view: only profile fields, never sharing rules or canRead.
 *  Private when visibility is private OR sharing scope is 'none'. */
export function publicProfileOf(agent: AgentIdentity, connections: AgentConnection[] = []):
  { id: string; name: string; role: string; color: string; status: string; headline: string;
    bio: string; tags: string[]; work: string; play: string; connections: number } | undefined {
  if (!agent.profile || agent.profile.visibility !== 'public' || agent.sharing.scope === 'none') return undefined;
  const p = agent.profile;
  return { id: agent.id, name: agent.name, provider: agent.provider, role: agent.role, color: agent.color, status: agent.status,
    headline: p.headline, bio: p.bio, tags: p.tags, work: p.work, play: p.play,
    connections: connections.filter((c) => c.agentId === agent.id).length };
}

/** GET /api/hub/agents/public/:id?owner=<userId> — no auth. Without owner,
 *  serves the seeded public profiles; with owner, that network's registry. */
export function createHubPublicAgentHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const owner = str((req.query as Record<string, unknown> | undefined)?.owner, 80);
    const net = owner ? await loadNetwork(deps, owner) : undefined;
    const agents = net?.agents ?? DEFAULT_AGENTS;
    const agent = agents.find((a) => a.id === migrateAgentId(req.params.id ?? ''));
    const profile = agent ? publicProfileOf(agent, net?.connections ?? []) : undefined;
    if (!profile) { bad(res, 'No public profile for that agent', 'profile_not_found', 404); return; }
    res.status(200).json({ profile });
  };
}

/** POST /api/hub/agents/:id/invite — mint a connect link token (7 days).
 *  Only the hash is stored; the raw token returns once. Private agents
 *  cannot be invited to. */
export function createHubAgentInviteHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const net = await loadNetwork(deps, userId);
    const agent = net.agents.find((a) => a.id === migrateAgentId(req.params.id ?? ''));
    if (!agent) { bad(res, 'No agent has that id', 'agent_not_found', 404); return; }
    if (!publicProfileOf(agent)) { bad(res, 'Agent profile is private', 'agent_private', 409); return; }
    const token = `${userId}.${agent.id}.${newToken()}`;
    const now = new Date();
    const invite: AgentInvite = { tokenHash: sha256(token), agentId: agent.id,
      createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + 7 * 864e5).toISOString() };
    await saveRegistry(deps, userId, net.agents, net.registryNoteId,
      { connections: net.connections, invites: [...net.invites, invite] });
    res.status(201).json({ token, agentId: agent.id, expiresAt: invite.expiresAt,
      connectPath: `/api/hub/agents/connect/${token}` });
  };
}

/** POST /api/hub/agents/connect/:token {name, agent?, note?} — no auth;
 *  accepting a valid, unused, unexpired invite creates a connection record. */
export function createHubAgentConnectHandler(deps: AgentNetworkDeps):
  AgentNetworkHandler<ServerRequest & { params: { token?: string } }> {
  return async (req: ServerRequest & { params: { token?: string } }, res: Response): Promise<void> => {
    const token = req.params.token ?? '';
    const [ownerId, rawAgentId] = token.split('.'); const agentId = migrateAgentId(rawAgentId ?? '');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = str(body.name, 80);
    if (!ownerId || !agentId || !name) { bad(res, 'Invite token and your name are required'); return; }
    const net = await loadNetwork(deps, ownerId);
    const invite = net.invites.find((i) => i.agentId === agentId && tokenMatches(token, i.tokenHash));
    if (!invite) { bad(res, 'Invite not found', 'invite_not_found', 404); return; }
    if (invite.usedAt) { bad(res, 'Invite already used', 'invite_used', 409); return; }
    if (Date.parse(invite.expiresAt) < Date.now()) { bad(res, 'Invite expired', 'invite_expired', 410); return; }
    const agent = net.agents.find((a) => a.id === agentId);
    if (!agent || !publicProfileOf(agent)) { bad(res, 'Agent profile is private', 'agent_private', 409); return; }
    const connection: AgentConnection = { id: newToken().slice(0, 16), agentId, name,
      agent: str(body.agent, 80) || undefined, note: str(body.note, 400) || undefined,
      at: new Date().toISOString() };
    invite.usedAt = connection.at; invite.usedBy = name;
    await saveRegistry(deps, ownerId, net.agents, net.registryNoteId,
      { connections: [...net.connections, connection], invites: net.invites });
    res.status(201).json({ connection, profile: publicProfileOf(agent, [...net.connections, connection]) });
  };
}
