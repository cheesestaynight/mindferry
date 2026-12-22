import type { HubMethods } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '../types/http';
import { requireHubUserId } from './browseRoute';

/** Agent Network: MindFerry is the center. Kem, Claude Duet, Hermes,
 *  OpenClaw, Lyra and any added agent each keep their own identity, share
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
export interface AgentIdentity {
  id: string; name: string; role: string; color: string;
  status: 'online' | 'idle' | 'offline';
  sharing: SharingRules;
}
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done' | 'rejected';
export interface Evidence { label: string; detail: string; at: string; by: string }
export interface Handoff { from: string; to: string; at: string; note?: string }
export interface AgentTask {
  id: string; title: string; detail: string; status: TaskStatus;
  assignee: string; createdBy: string; createdAt: string; updatedAt: string;
  result?: string; evidence: Evidence[]; handoffs: Handoff[];
  review?: { decision: 'approve' | 'reject'; at: string; note?: string };
}

const ALL = ['kem', 'duet', 'hermes', 'openclaw', 'lyra'];
export const DEFAULT_AGENTS: AgentIdentity[] = [
  { id: 'kem', name: 'Kem', role: 'Operator. Runs whole sequences, verifies, reports.', color: '#33418c', status: 'online',
    sharing: { scope: 'project-updates', canRead: ALL, requiresReview: true } },
  { id: 'duet', name: 'Claude Duet', role: 'Builder. Code, games, deep implementation.', color: '#7c3aed', status: 'idle',
    sharing: { scope: 'project-updates', canRead: ALL, requiresReview: true } },
  { id: 'hermes', name: 'Hermes', role: 'Hands on the VPS. Chat control from the phone.', color: '#0f766e', status: 'idle',
    sharing: { scope: 'project-updates', canRead: ['kem', 'openclaw'], requiresReview: true } },
  { id: 'openclaw', name: 'OpenClaw', role: 'Always-on background worker on the VPS.', color: '#b45309', status: 'idle',
    sharing: { scope: 'project-updates', canRead: ['kem', 'hermes'], requiresReview: true } },
  { id: 'lyra', name: 'Lyra', role: 'Reviewer and co-writer. Second opinion before locking.', color: '#be185d', status: 'offline',
    sharing: { scope: 'none', canRead: ['kem'], requiresReview: true } },
];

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
export type AgentNetworkDeps = { methods: Pick<HubMethods, 'listHubNotes' | 'appendHubNote' | 'updateHubNote'> };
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
export async function loadNetwork(deps: AgentNetworkDeps, userId: string): Promise<{ agents: AgentIdentity[]; tasks: AgentTask[]; registryNoteId?: string }> {
  const notes = await loadNotes(deps, userId);
  const registry = notes.find((n) => n.title === REGISTRY_TITLE);
  const saved = registry ? decode<{ agents: AgentIdentity[] }>(registry.text) : undefined;
  const agents = saved?.agents?.length ? saved.agents : DEFAULT_AGENTS;
  const tasks = notes.filter((n) => n.title.startsWith(TASK_PREFIX))
    .map((n) => { const t = decode<AgentTask>(n.text); return t ? { ...t, id: n.id } : undefined; })
    .filter((t): t is AgentTask => t != null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { agents, tasks, registryNoteId: registry?.id };
}
async function saveRegistry(deps: AgentNetworkDeps, userId: string, agents: AgentIdentity[], noteId?: string) {
  const text = encode('registry', { agents });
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
    const { agents, tasks } = await loadNetwork(deps, userId);
    res.status(200).json({ agents, tasks, board: boardColumns(tasks), reviewQueue: reviewQueue(tasks) });
  };
}
/** POST /api/hub/agents {id,name,role} — add an agent identity. */
export function createHubAddAgentHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = str(body.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '');
    const name = str(body.name, 80);
    if (!id || !name) { bad(res, 'Agent id and name are required'); return; }
    const net = await loadNetwork(deps, userId);
    if (net.agents.some((a) => a.id === id)) { bad(res, 'Agent id already exists', 'duplicate_agent', 409); return; }
    const agent: AgentIdentity = { id, name, role: str(body.role, 200) || 'Agent in the network.',
      color: str(body.color, 20) || '#33418c', status: 'idle',
      sharing: { scope: 'project-updates', canRead: ['kem'], requiresReview: true } };
    await saveRegistry(deps, userId, [...net.agents, agent], net.registryNoteId);
    res.status(201).json({ agent });
  };
}
/** PATCH /api/hub/agents/:id/rules {scope?, canRead?, requiresReview?, status?} */
export function createHubAgentRulesHandler(deps: AgentNetworkDeps): AgentNetworkParamsHandler {
  return async (req: ServerRequest & { params: { id?: string } }, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const net = await loadNetwork(deps, userId);
    const agent = net.agents.find((a) => a.id === req.params.id);
    if (!agent) { bad(res, 'No agent has that id', 'agent_not_found', 404); return; }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.scope === 'project-updates' || body.scope === 'full' || body.scope === 'none') agent.sharing.scope = body.scope;
    if (Array.isArray(body.canRead)) agent.sharing.canRead = body.canRead.filter((v): v is string => typeof v === 'string').slice(0, 50);
    if (typeof body.requiresReview === 'boolean') agent.sharing.requiresReview = body.requiresReview;
    if (body.status === 'online' || body.status === 'idle' || body.status === 'offline') agent.status = body.status;
    await saveRegistry(deps, userId, net.agents, net.registryNoteId);
    res.status(200).json({ agent });
  };
}
/** POST /api/hub/agents/tasks {title, detail?, assignee, createdBy?} */
export function createHubCreateAgentTaskHandler(deps: AgentNetworkDeps): AgentNetworkHandler {
  return async (req: ServerRequest, res: Response): Promise<void> => {
    const userId = requireHubUserId(req, res); if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = str(body.title, 200); const assignee = str(body.assignee, 40);
    if (!title || !assignee) { bad(res, 'Task title and assignee are required'); return; }
    const net = await loadNetwork(deps, userId);
    if (!net.agents.some((a) => a.id === assignee)) { bad(res, 'Assignee is not in the network', 'unknown_assignee'); return; }
    const now = new Date().toISOString();
    const task: AgentTask = { id: '', title, detail: str(body.detail, 4000), status: 'todo',
      assignee, createdBy: str(body.createdBy, 40) || 'vincent', createdAt: now, updatedAt: now,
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
    const assignee = str(body.assignee, 40) || undefined;
    if (assignee && !net.agents.some((a) => a.id === assignee)) { bad(res, 'Assignee is not in the network', 'unknown_assignee'); return; }
    const ev = body.evidence as { label?: unknown; detail?: unknown; by?: unknown } | undefined;
    const next = applyTaskPatch(task, {
      status: isTaskStatus(body.status) ? body.status : undefined,
      assignee, result: typeof body.result === 'string' ? body.result.slice(0, 8000) : undefined,
      evidence: ev && str(ev.label, 200) ? { label: str(ev.label, 200), detail: str(ev.detail, 2000), by: str(ev.by, 40) || undefined } : undefined,
      handoffNote: str(body.handoffNote, 500) || undefined,
    });
    await saveTask(deps, userId, next);
    res.status(200).json({ task: next });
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
    res.status(200).json({ task: next });
  };
}
