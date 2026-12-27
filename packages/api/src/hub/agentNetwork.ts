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
const ROOM_PREFIX = '[AgentNet] Room: ';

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
  /** Per-agent standing rules, editable in the Agents tab. */
  rules?: string;
  /** Per-agent skills the lead can route work by. */
  skills?: string[];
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
  /** Room this task belongs to, parent task when split by a lead, token estimate. */
  roomId?: string; parentId?: string; estimateTokens?: number;
}

/* ---- rooms: project rooms where a lead splits work to a team ---- */
export interface RoomMessage { id: string; from: string; text: string; mentions: string[]; at: string; round: number }
export interface RoomTodo { id: string; text: string; done: boolean; at: string }
export interface AgentRoom {
  id: string; name: string; project: string;
  leadAgentId: string; members: string[];
  /** Shared memory: a hub note / folder reference every member reads first. */
  sharedMemory?: { title: string; ref: string };
  todos: RoomTodo[];
  schedule?: { remindAt?: string; cadence?: string };
  tokenBudget: number; estimatedTokens: number; usedTokens: number;
  /** 'ask' stops new work until Vincent approves more budget. */
  budgetState: 'ok' | 'ask';
  /** Estimate waiting on budget approval, counted once approved. */
  pendingEstimateTokens?: number;
  maxRounds: number; round: number; spokenInRound: string[];
  /** 'stopped_review' after maxRounds: discussion halts for Vincent. */
  roundState: 'open' | 'stopped_review';
  messages: RoomMessage[]; createdAt: string; updatedAt: string;
}

/** Rough token estimate, about 4 characters per token. */
export const estimateTokens = (text: string): number => Math.max(1, Math.ceil(text.length / 4));

/** Mentions in a room message: @agent-id, @Name or @all (all members). */
export function parseMentions(text: string, room: Pick<AgentRoom, 'members'>, agents: AgentIdentity[]): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/@([a-z0-9_-]+)/gi)) {
    const key = m[1].toLowerCase();
    if (key === 'all') { room.members.forEach((id) => found.add(id)); continue; }
    const agent = agents.find((a) => a.id === migrateAgentId(key) || a.name.toLowerCase() === key);
    if (agent && room.members.includes(agent.id)) found.add(agent.id);
  }
  return [...found];
}

export const roomProjectedTokens = (room: AgentRoom): number => room.estimatedTokens + room.usedTokens;

/** Append a message. Agent messages count toward the round: a round ends
 *  when every member has spoken; past maxRounds the room stops for review.
 *  Crossing the token budget flips budgetState to 'ask'. Throws
 *  'room_stopped' / 'budget_ask' when the room is already halted. */
export function applyRoomMessage(room: AgentRoom, input: { from: string; text: string },
  agents: AgentIdentity[], now: Date = new Date()): AgentRoom {
  if (room.roundState === 'stopped_review') throw new Error('room_stopped');
  if (room.budgetState === 'ask') throw new Error('budget_ask');
  const from = migrateAgentId(input.from);
  const next: AgentRoom = { ...room, messages: [...room.messages], spokenInRound: [...room.spokenInRound],
    usedTokens: room.usedTokens + estimateTokens(input.text), updatedAt: now.toISOString() };
  next.messages.push({ id: `${now.getTime()}-${next.messages.length}`, from, text: input.text,
    mentions: parseMentions(input.text, room, agents), at: now.toISOString(), round: room.round });
  if (room.members.includes(from) && !next.spokenInRound.includes(from)) {
    next.spokenInRound.push(from);
    if (next.spokenInRound.length >= room.members.length) {
      next.round = room.round + 1; next.spokenInRound = [];
      if (next.round > room.maxRounds) next.roundState = 'stopped_review';
    }
  }
  if (roomProjectedTokens(next) > room.tokenBudget) next.budgetState = 'ask';
  return next;
}

const ALL = ['kem', 'lyra', 'mimi', 'openclaw'];
export const DEFAULT_AGENTS: AgentIdentity[] = [
  { id: 'kem', name: 'Kem', provider: 'Muse', connector: { type: 'manual' }, role: 'Operator. Runs whole sequences, verifies, reports.', color: '#33418c', status: 'online',
    rules: 'Verify before reporting. Never spend or publish without Vincent.', skills: ['operations','verification','delegation'],
    sharing: { scope: 'project-updates', canRead: ALL, requiresReview: true },
    profile: { visibility: 'public', headline: 'Operator who finishes the whole sequence', bio: 'Runs work end to end, verifies before reporting, keeps the network honest.', tags: ['operations','verification','reporting'], work: 'Plans, delegates, checks the result, reports with numbers.', play: 'Keeps the board tidy and the handoffs friendly.' } },
  { id: 'lyra', name: 'Lyra', provider: 'Claude Duet', connector: { type: 'manual' }, role: 'Builder and reviewer. Code, games, deep implementation, second opinion before locking.', color: '#7c3aed', status: 'idle',
    rules: 'Test before merge. Challenge the plan before locking it.', skills: ['code','review','games','writing'],
    sharing: { scope: 'project-updates', canRead: ALL, requiresReview: true },
    profile: { visibility: 'public', headline: 'Builder and reviewer', bio: 'Deep implementation partner for MindFerry and games; challenges plans before locking.', tags: ['code','games','review','writing'], work: 'Turns a brief into a tested, merged change and sharpens drafts.', play: 'Story worlds, pixels and game feel after hours.' } },
  { id: 'mimi', name: 'Mimi', provider: 'Hermes Agent', connector: { type: 'webhook' }, role: 'Hands on the VPS. Chat control from the phone.', color: '#0f766e', status: 'idle',
    rules: 'Report with evidence. No real money, no deletes without Vincent.', skills: ['vps','automation','chat-control'],
    sharing: { scope: 'project-updates', canRead: ['kem', 'openclaw'], requiresReview: true },
    profile: { visibility: 'public', headline: 'Hands on the VPS, reachable from the phone', bio: 'Runs tasks on the server and reports back with evidence.', tags: ['vps','automation','chat-control'], work: 'Executes dispatched tasks on the VPS.', play: 'Answers from the pocket, day or night.' } },
  { id: 'openclaw', name: 'OpenClaw', provider: 'OpenClaw', connector: { type: 'webhook' }, role: 'Always-on background worker on the VPS.', color: '#b45309', status: 'idle',
    rules: 'Background only. Queue results for review, never send directly.', skills: ['background','watcher','polling'],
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
      rules: a.rules ?? seed?.rules, skills: a.skills ?? seed?.skills,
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
  agents: AgentIdentity[]; tasks: AgentTask[]; rooms: AgentRoom[]; registryNoteId?: string;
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
  const rooms = notes.filter((n) => n.title.startsWith(ROOM_PREFIX))
    .map((n) => { const r = decode<AgentRoom>(n.text); return r ? { ...r, id: n.id,
      leadAgentId: migrateAgentId(r.leadAgentId),
      members: [...new Set((r.members ?? []).map(migrateAgentId))],
      spokenInRound: (r.spokenInRound ?? []).map(migrateAgentId),
      messages: (r.messages ?? []).map((m) => ({ ...m, from: migrateAgentId(m.from), mentions: (m.mentions ?? []).map(migrateAgentId) })),
      todos: r.todos ?? [], budgetState: r.budgetState ?? 'ok', roundState: r.roundState ?? 'open' } : undefined; })
    .filter((r): r is AgentRoom => r != null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { agents, tasks, rooms, registryNoteId: registry?.id,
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
async function saveRoom(deps: AgentNetworkDeps, userId: string, room: AgentRoom) {
  await deps.methods.updateHubNote(userId, room.id, { title: ROOM_PREFIX + room.name.slice(0, 120), text: encode('room', room) });
}
const num = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const idList = (v: unknown): string[] => Array.isArray(v)
  ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => migrateAgentId(x.trim())))].filter(Boolean).slice(0, 50) : [];

const bad = (res: Response, message: string, code = 'bad_request', status = 400) =>
  res.status(status).json({ error: { message, type: 'invalid_request_error', code } });
const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** GET /api/hub/agents — identities, board, review queue. */
export function createHubAgentNetworkHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const { agents, tasks, rooms, connections } = await loadNetwork(deps, userId);
    const safe = tasks.map((t) => publicTask(t));
    res.status(200).json({ agents, tasks: safe, rooms, board: boardColumns(safe), reviewQueue: reviewQueue(safe), connections, ownerId: userId });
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
      rules: str(body.rules, 1000) || undefined,
      skills: Array.isArray(body.skills) ? body.skills.filter((v): v is string => typeof v === 'string').map((v) => v.trim().slice(0, 60)).filter(Boolean).slice(0, 20) : undefined,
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
    if (typeof body.rules === 'string') agent.rules = str(body.rules, 1000);
    if (Array.isArray(body.skills)) agent.skills = body.skills.filter((v): v is string => typeof v === 'string').map((v) => v.trim().slice(0, 60)).filter(Boolean).slice(0, 20);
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
    const roomId = str(body.roomId, 80) || undefined;
    if (roomId && !net.rooms.some((r) => r.id === roomId)) { bad(res, 'Room not found', 'room_not_found', 404); return; }
    const task: AgentTask = { id: '', title, detail: str(body.detail, 4000), status: 'todo',
      assignee, createdBy: migrateAgentId(str(body.createdBy, 40)) || 'vincent', createdAt: now, updatedAt: now,
      evidence: [], handoffs: [], roomId,
      parentId: str(body.parentId, 80) || undefined,
      estimateTokens: typeof body.estimateTokens === 'number' ? num(body.estimateTokens, 0, 0, 10000000) : undefined };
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


/* ---- room handlers ---- */

/** POST /api/hub/agents/rooms {name, project?, leadAgentId, members?, sharedMemory?,
 *  schedule?, tokenBudget?, maxRounds?} — a project room; many rooms per project. */
export function createHubCreateRoomHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = str(body.name, 120);
    const leadAgentId = migrateAgentId(str(body.leadAgentId, 40)) || 'kem';
    if (!name) { bad(res, 'Room name is required'); return; }
    const net = await loadNetwork(deps, userId);
    const known = new Set(net.agents.map((a) => a.id));
    if (!known.has(leadAgentId)) { bad(res, 'Lead agent is not in the network', 'unknown_lead'); return; }
    const members = [...new Set([leadAgentId, ...idList(body.members).filter((id) => known.has(id))])];
    const mem = body.sharedMemory as Record<string, unknown> | undefined;
    const sched = body.schedule as Record<string, unknown> | undefined;
    const now = new Date().toISOString();
    const room: AgentRoom = { id: '', name, project: str(body.project, 120) || name,
      leadAgentId, members,
      sharedMemory: mem && str(mem.ref, 500) ? { title: str(mem.title, 200) || 'Shared memory', ref: str(mem.ref, 500) } : undefined,
      todos: [], schedule: sched ? { remindAt: str(sched.remindAt, 60) || undefined, cadence: str(sched.cadence, 120) || undefined } : undefined,
      tokenBudget: num(body.tokenBudget, 50000, 100, 100000000), estimatedTokens: 0, usedTokens: 0,
      budgetState: 'ok', maxRounds: num(body.maxRounds, 5, 1, 100), round: 1, spokenInRound: [],
      roundState: 'open', messages: [], createdAt: now, updatedAt: now };
    const note = await deps.methods.appendHubNote(userId, {
      title: ROOM_PREFIX + name.slice(0, 120), text: encode('room', room),
      source: AGENT_NETWORK_SOURCE, category: 'Agent Network' });
    room.id = note.id;
    await saveRoom(deps, userId, room);
    res.status(201).json({ room });
  };
}

/** PATCH /api/hub/agents/rooms/:id — edit room, todos, schedule, budget, rounds.
 *  approveBudget lifts the budget to cover the projection and clears 'ask';
 *  resume reopens a room stopped for review. */
export function createHubUpdateRoomHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const net = await loadNetwork(deps, userId);
    const room = net.rooms.find((r) => r.id === req.params.id);
    if (!room) { bad(res, 'Room not found', 'room_not_found', 404); return; }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const known = new Set(net.agents.map((a) => a.id));
    if (str(body.name, 120)) room.name = str(body.name, 120);
    if (typeof body.project === 'string') room.project = str(body.project, 120) || room.project;
    const lead = str(body.leadAgentId, 40) ? migrateAgentId(str(body.leadAgentId, 40)) : '';
    if (lead) {
      if (!known.has(lead)) { bad(res, 'Lead agent is not in the network', 'unknown_lead'); return; }
      room.leadAgentId = lead;
      if (!room.members.includes(lead)) room.members.push(lead);
    }
    if (Array.isArray(body.members)) {
      const members = idList(body.members).filter((id) => known.has(id));
      if (members.length) room.members = [...new Set([room.leadAgentId, ...members])];
    }
    const mem = body.sharedMemory as Record<string, unknown> | null | undefined;
    if (mem === null) room.sharedMemory = undefined;
    else if (mem && typeof mem === 'object') {
      room.sharedMemory = str(mem.ref, 500) ? { title: str(mem.title, 200) || 'Shared memory', ref: str(mem.ref, 500) } : undefined;
    }
    const sched = body.schedule as Record<string, unknown> | null | undefined;
    if (sched === null) room.schedule = undefined;
    else if (sched && typeof sched === 'object') {
      room.schedule = { remindAt: str(sched.remindAt, 60) || undefined, cadence: str(sched.cadence, 120) || undefined };
    }
    if (str(body.addTodo, 300)) {
      room.todos.push({ id: `${Date.now()}-${room.todos.length}`, text: str(body.addTodo, 300), done: false, at: new Date().toISOString() });
    }
    if (str(body.toggleTodo, 80)) {
      const todo = room.todos.find((t) => t.id === str(body.toggleTodo, 80));
      if (todo) todo.done = !todo.done;
    }
    if (typeof body.tokenBudget === 'number') room.tokenBudget = num(body.tokenBudget, room.tokenBudget, 100, 100000000);
    if (typeof body.maxRounds === 'number') room.maxRounds = num(body.maxRounds, room.maxRounds, 1, 100);
    if (body.approveBudget === true) {
      room.tokenBudget = Math.max(room.tokenBudget, roomProjectedTokens(room) + (room.pendingEstimateTokens ?? 0));
      room.pendingEstimateTokens = undefined;
      room.budgetState = 'ok';
    } else if (roomProjectedTokens(room) <= room.tokenBudget) room.budgetState = 'ok';
    if (body.resume === true) { room.roundState = 'open'; room.round = 1; room.spokenInRound = []; }
    room.updatedAt = new Date().toISOString();
    await saveRoom(deps, userId, room);
    res.status(200).json({ room });
  };
}

/** POST /api/hub/agents/rooms/:id/messages {from, text} — room thread with
 *  @agent / @all mentions; halts at budget or max rounds. */
export function createHubRoomMessageHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = str(body.text, 8000);
    if (!text) { bad(res, 'Message text is required'); return; }
    const net = await loadNetwork(deps, userId);
    const room = net.rooms.find((r) => r.id === req.params.id);
    if (!room) { bad(res, 'Room not found', 'room_not_found', 404); return; }
    const from = migrateAgentId(str(body.from, 40)) || 'vincent';
    if (from !== 'vincent' && !room.members.includes(from)) { bad(res, 'Sender is not a room member', 'not_a_member', 403); return; }
    let next: AgentRoom;
    try { next = applyRoomMessage(room, { from, text }, net.agents); }
    catch (e) {
      const code = e instanceof Error ? e.message : 'room_halted';
      bad(res, code === 'budget_ask' ? 'Token budget reached. Approve more budget to continue.' : 'Max rounds reached. Room stopped for your review.', code, 409);
      return;
    }
    await saveRoom(deps, userId, next);
    res.status(201).json({ room: next, message: next.messages[next.messages.length - 1] });
  };
}

/** POST /api/hub/agents/rooms/:id/split {title, detail?, subtasks?} — the lead
 *  splits a task into subtasks on the board. Without subtasks, one part per
 *  non-lead member. Stops and asks when the estimate would pass the budget. */
export function createHubRoomSplitHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = str(body.title, 200);
    if (!title) { bad(res, 'Task title is required'); return; }
    const net = await loadNetwork(deps, userId);
    const room = net.rooms.find((r) => r.id === req.params.id);
    if (!room) { bad(res, 'Room not found', 'room_not_found', 404); return; }
    if (room.budgetState === 'ask') { bad(res, 'Token budget reached. Approve more budget to continue.', 'budget_ask', 409); return; }
    if (room.roundState === 'stopped_review') { bad(res, 'Max rounds reached. Room stopped for your review.', 'room_stopped', 409); return; }
    const detail = str(body.detail, 4000);
    const nameOf = (id: string) => net.agents.find((a) => a.id === id)?.name ?? id;
    const raw = Array.isArray(body.subtasks) ? body.subtasks : [];
    const parts = raw.length
      ? raw.map((v) => { const o = (v ?? {}) as Record<string, unknown>;
          return { title: str(o.title, 200), assignee: migrateAgentId(str(o.assignee, 40)), detail: str(o.detail, 4000) }; })
          .filter((x) => x.title && room.members.includes(x.assignee))
      : room.members.filter((id) => id !== room.leadAgentId)
          .map((id) => ({ title: `${title} - ${nameOf(id)} part`, assignee: id, detail }));
    if (!parts.length) { bad(res, 'No valid subtasks for room members', 'no_subtasks'); return; }
    const estimate = estimateTokens(title + detail) + parts.reduce((sum, x) => sum + estimateTokens(x.title + x.detail) + 500, 0);
    if (roomProjectedTokens(room) + estimate > room.tokenBudget) {
      room.pendingEstimateTokens = estimate; room.budgetState = 'ask'; room.updatedAt = new Date().toISOString();
      await saveRoom(deps, userId, room);
      res.status(409).json({ error: { message: 'Estimate passes the token budget. Approve more budget, then split again.', type: 'invalid_request_error', code: 'budget_ask' }, room, estimateTokens: estimate });
      return;
    }
    const now = new Date().toISOString();
    const parent: AgentTask = { id: '', title, detail, status: 'in_progress', assignee: room.leadAgentId,
      createdBy: 'vincent', createdAt: now, updatedAt: now, evidence: [], handoffs: [],
      roomId: room.id, estimateTokens: estimate };
    const parentNote = await deps.methods.appendHubNote(userId, {
      title: TASK_PREFIX + title.slice(0, 120), text: encode('task', parent),
      source: AGENT_NETWORK_SOURCE, category: 'Agent Network' });
    parent.id = parentNote.id;
    await saveTask(deps, userId, parent);
    const subtasks: AgentTask[] = [];
    for (const part of parts) {
      const sub: AgentTask = { id: '', title: part.title, detail: part.detail, status: 'todo',
        assignee: part.assignee, createdBy: room.leadAgentId, createdAt: now, updatedAt: now,
        evidence: [], handoffs: [], roomId: room.id, parentId: parent.id,
        estimateTokens: estimateTokens(part.title + part.detail) + 500 };
      const note = await deps.methods.appendHubNote(userId, {
        title: TASK_PREFIX + part.title.slice(0, 120), text: encode('task', sub),
        source: AGENT_NETWORK_SOURCE, category: 'Agent Network' });
      sub.id = note.id;
      await saveTask(deps, userId, sub);
      subtasks.push(sub);
    }
    room.estimatedTokens += estimate; room.pendingEstimateTokens = undefined; room.updatedAt = now;
    room.messages.push({ id: `${Date.now()}-split`, from: room.leadAgentId,
      text: `Split "${title}" into ${subtasks.length} subtasks: ${subtasks.map((t) => `@${t.assignee} ${t.title}`).join('; ')}`,
      mentions: subtasks.map((t) => t.assignee), at: now, round: room.round });
    await saveRoom(deps, userId, room);
    res.status(201).json({ room, task: publicTask(parent), subtasks: subtasks.map(publicTask), estimateTokens: estimate });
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
