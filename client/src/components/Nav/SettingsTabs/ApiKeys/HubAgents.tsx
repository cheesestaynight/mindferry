import { useRef, useState } from 'react';
import { Button, Input, Spinner } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentConnection, THubAgentTask, THubAgentTaskStatus } from 'librechat-data-provider';
import { useHubAgentNetworkQuery, useHubAgentNetworkMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

const COLUMNS: THubAgentTaskStatus[] = ['todo', 'in_progress', 'review', 'done', 'rejected'];
const SCOPE_KEYS: Record<THubAgent['sharing']['scope'], string> = {
  'project-updates': 'com_ui_context_hub_agents_scope_project',
  full: 'com_ui_context_hub_agents_scope_full',
  none: 'com_ui_context_hub_agents_scope_none',
};
const isPublic = (a: THubAgent) => a.profile?.visibility === 'public' && a.sharing.scope !== 'none';
const copyText = async (text: string) => { try { await navigator.clipboard.writeText(text); } catch { /* clipboard unavailable */ } };
const stamp = (iso: string) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function ProfileModal({ agent, ownerId, connections, onClose }: {
  agent: THubAgent; ownerId: string; connections: THubAgentConnection[]; onClose: () => void;
}) {
  const localize = useLocalize();
  const [invite, setInvite] = useState('');
  const [copied, setCopied] = useState(false);
  const inviteMut = useHubAgentNetworkMutation(async () => {
    const r = await dataService.createHubAgentInvite(agent.id);
    setInvite(`${window.location.origin}/api/hub/agents/connect/${r.token}`);
    return r;
  });
  const p = agent.profile;
  const mine = connections.filter((c) => c.agentId === agent.id);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={agent.name}>
      <div className="mf-rise bg-surface-primary w-full max-w-lg overflow-hidden rounded-[2rem] shadow-2xl">
        <div className="p-8 pb-6" style={{ background: `linear-gradient(135deg, ${agent.color}26, transparent 70%)` }}>
          <span className="flex items-center gap-4">
            <span aria-hidden="true" className="mf-agent-orb mf-agent-orb-lg" style={{ '--mf-orb': agent.color } as React.CSSProperties}>
              {agent.name.slice(0, 1)}
            </span>
            <span>
              <span className="mf-agent-name block">{agent.name}</span>{agent.provider && <span className="text-text-tertiary block text-xs">{agent.provider}{agent.connector ? ` · ${agent.connector.type}` : ''}</span>}
              <span className="text-text-secondary block text-sm">{p?.headline || agent.role}</span>
              <span className="mf-mono text-text-tertiary block">{agent.id} · {agent.status} · {localize('com_ui_context_hub_agents_connections', { 0: String(mine.length) })}</span>
            </span>
          </span>
          {p?.bio && <p className="text-text-secondary mt-4 text-sm leading-relaxed">{p.bio}</p>}
          {p && p.tags.length > 0 && (
            <span className="mt-3 flex flex-wrap gap-1.5">
              {p.tags.map((t) => <span key={t} className="bg-surface-secondary text-text-secondary rounded-full px-2.5 py-1 text-xs">{t}</span>)}
            </span>
          )}
          {p && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="bg-surface-secondary rounded-2xl p-3">
                <span className="text-text-tertiary text-xs font-semibold uppercase tracking-wide">{localize('com_ui_context_hub_agents_work')}</span>
                <p className="text-text-secondary mt-1 text-xs leading-relaxed">{p.work}</p>
              </div>
              <div className="bg-surface-secondary rounded-2xl p-3">
                <span className="text-text-tertiary text-xs font-semibold uppercase tracking-wide">{localize('com_ui_context_hub_agents_play')}</span>
                <p className="text-text-secondary mt-1 text-xs leading-relaxed">{p.play}</p>
              </div>
            </div>
          )}
          {mine.length > 0 && (
            <p className="text-text-tertiary mt-3 text-xs">{mine.map((c) => c.agent ? `${c.name} (${c.agent})` : c.name).join(' · ')}</p>
          )}
        </div>
        <div className="flex flex-col gap-2 p-6 pt-2">
          {isPublic(agent) && (
            <span className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={async () => {
                await copyText(`${window.location.origin}/api/hub/agents/public/${agent.id}?owner=${ownerId}`);
                setCopied(true);
              }}>{localize('com_ui_context_hub_agents_copy_public_link')}</Button>
              <Button size="sm" disabled={inviteMut.isLoading} onClick={() => inviteMut.mutate(undefined as never)}>
                {localize('com_ui_context_hub_agents_create_invite')}
              </Button>
              {copied && <span className="text-text-tertiary self-center text-xs">{localize('com_ui_context_hub_agents_link_copied')}</span>}
            </span>
          )}
          {invite && (
            <>
              <Input readOnly value={invite} aria-label={localize('com_ui_context_hub_agents_create_invite')}
                onFocus={(e) => e.target.select()} />
              <span className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={async () => { await copyText(invite); setCopied(true); }}>
                  {localize('com_ui_context_hub_agents_copy_public_link')}
                </Button>
                <span className="text-text-tertiary text-xs">{localize('com_ui_context_hub_agents_invite_hint')}</span>
              </span>
            </>
          )}
          <Button size="sm" variant="outline" onClick={onClose}>{localize('com_ui_context_hub_agents_close')}</Button>
        </div>
      </div>
    </div>
  );
}

function AgentCard({ agent, agents, tasks, ownerId, connections }: {
  agent: THubAgent; agents: THubAgent[]; tasks: THubAgentTask[]; ownerId: string; connections: THubAgentConnection[];
}) {
  const localize = useLocalize();
  const [showProfile, setShowProfile] = useState(false);
  const rules = useHubAgentNetworkMutation((scope: THubAgent['sharing']['scope']) =>
    dataService.updateHubAgentRules(agent.id, { scope }));
  const visibility = useHubAgentNetworkMutation((v: 'public' | 'private') =>
    dataService.updateHubAgentRules(agent.id, { profile: { visibility: v } }));
  const pause = useHubAgentNetworkMutation((status: THubAgent['status']) =>
    dataService.updateHubAgentRules(agent.id, { status }));
  const mine = tasks.filter((t) => t.assignee === agent.id);
  const nowTask = mine.find((t) => t.status === 'in_progress') ?? mine.find((t) => t.status === 'review');
  const reviewCount = mine.filter((t) => t.status === 'review').length;
  const paused = agent.status !== 'online';
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const p = agent.profile;
  const count = connections.filter((c) => c.agentId === agent.id).length;
  return (
    <li className="mf-agent-card flex flex-col gap-3 p-5" style={{ borderLeftColor: agent.color }}>
      <span className="flex items-center gap-3">
        <span aria-hidden="true" className={`mf-agent-orb relative shrink-0 ${paused ? 'mf-agent-orb-paused' : ''}`} style={{ '--mf-orb': agent.color } as React.CSSProperties}>
          {agent.name.slice(0, 1)}
          <span className={`${agent.status === 'online' ? 'mf-status-dot ' : ''}absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${agent.status === 'online' ? 'bg-emerald-500' : agent.status === 'idle' ? 'bg-amber-400' : 'bg-gray-400'}`} />
        </span>
        <span className="min-w-0">
          <span className="mf-agent-name block truncate">{agent.name}</span>{agent.provider && <span className="text-text-tertiary block truncate text-xs">{agent.provider}{agent.connector ? ` · ${agent.connector.type}` : ''}</span>}
          <span className="mf-mono text-text-tertiary block">{agent.id} · {agent.status}</span>
          <span className="text-text-tertiary block truncate text-xs">{p?.headline || agent.role}</span>
        </span>
        <span className={`ml-auto shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${isPublic(agent) ? 'bg-emerald-500/15 text-emerald-600' : 'bg-surface-primary text-text-tertiary'}`}>
          {localize(isPublic(agent) ? 'com_ui_context_hub_agents_public' : 'com_ui_context_hub_agents_private')}
        </span>
      </span>
      <span className="text-text-secondary text-sm leading-relaxed">{agent.role}</span>
      <span className="flex items-center gap-2 text-sm" aria-live="polite">
        <span aria-hidden="true" className={`${nowTask && !paused ? 'mf-status-dot ' : ''}h-2 w-2 shrink-0 rounded-full ${paused ? 'bg-amber-400' : nowTask ? 'bg-emerald-500' : 'bg-gray-400'}`} />
        <span className="min-w-0 truncate">
          {paused
            ? localize('com_ui_context_hub_agents_now_paused')
            : nowTask
              ? localize('com_ui_context_hub_agents_now', { 0: nowTask.title })
              : localize('com_ui_context_hub_agents_now_idle')}
        </span>
        {nowTask && <span className="mf-mono text-text-tertiary shrink-0">{stamp(nowTask.updatedAt)}</span>}
      </span>
      <span className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" disabled={pause.isLoading}
          onClick={() => pause.mutate(paused ? 'online' : 'idle')}>
          {localize(paused ? 'com_ui_context_hub_agents_resume' : 'com_ui_context_hub_agents_pause')}
        </Button>
        <Button size="sm" variant={reviewCount > 0 ? 'default' : 'outline'}
          onClick={() => document.getElementById('mf-agents-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          {localize('com_ui_context_hub_agents_review_count', { 0: String(reviewCount) })}
        </Button>
      </span>
      {p && p.tags.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {p.tags.map((t) => <span key={t} className="bg-surface-primary text-text-secondary rounded-full px-2.5 py-1 text-xs">{t}</span>)}
        </span>
      )}
      {p && (
        <span className="text-text-secondary grid gap-2 text-xs leading-relaxed sm:grid-cols-2">
          <span><strong className="text-text-primary">{localize('com_ui_context_hub_agents_work')}:</strong> {p.work}</span>
          <span><strong className="text-text-primary">{localize('com_ui_context_hub_agents_play')}:</strong> {p.play}</span>
        </span>
      )}
      <span className="text-text-tertiary text-xs">
        {localize('com_ui_context_hub_agents_sharing', {
          0: localize(SCOPE_KEYS[agent.sharing.scope]),
          1: agent.sharing.canRead.map(nameOf).join(', ') || 'none',
          2: localize(agent.sharing.requiresReview
            ? 'com_ui_context_hub_agents_review_required'
            : 'com_ui_context_hub_agents_review_optional'),
        })} · {localize('com_ui_context_hub_agents_connections', { 0: String(count) })}
      </span>
      <span className="mt-auto flex flex-wrap gap-1.5" role="group" aria-label={`${agent.name} sharing scope`}>
        {(Object.keys(SCOPE_KEYS) as Array<THubAgent['sharing']['scope']>).map((scope) => (
          <Button key={scope} size="sm" variant={agent.sharing.scope === scope ? 'default' : 'outline'}
            disabled={rules.isLoading} onClick={() => rules.mutate(scope)}>
            {localize(SCOPE_KEYS[scope])}
          </Button>
        ))}
        <Button size="sm" variant="outline" disabled={visibility.isLoading}
          onClick={() => visibility.mutate(p?.visibility === 'public' ? 'private' : 'public')}>
          {localize(p?.visibility === 'public' ? 'com_ui_context_hub_agents_private' : 'com_ui_context_hub_agents_public')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setShowProfile(true)}>
          {localize('com_ui_context_hub_agents_view_profile')}
        </Button>
      </span>
      {showProfile && (
        <ProfileModal agent={agent} ownerId={ownerId} connections={connections} onClose={() => setShowProfile(false)} />
      )}
    </li>
  );
}

function TaskCard({ task, agents, onReview }: { task: THubAgentTask; agents: THubAgent[]; onReview?: (task: THubAgentTask, decision: 'approve' | 'reject') => void }) {
  const localize = useLocalize();
  const [evidence, setEvidence] = useState('');
  const [result, setResult] = useState(task.result ?? '');
  const update = useHubAgentNetworkMutation(
    (patch: Parameters<typeof dataService.updateHubAgentTask>[1]) =>
      dataService.updateHubAgentTask(task.id, patch));
  const review = useHubAgentNetworkMutation((decision: 'approve' | 'reject') =>
    dataService.reviewHubAgentTask(task.id, decision));
  const dispatch = useHubAgentNetworkMutation(() => dataService.dispatchHubAgentTask(task.id));
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const busy = update.isLoading || review.isLoading || dispatch.isLoading;
  const [dragX, setDragX] = useState(0);
  const [flying, setFlying] = useState<'approve' | 'reject' | null>(null);
  const dragStart = useRef<number | null>(null);
  const decide = (decision: 'approve' | 'reject') => {
    setFlying(decision);
    window.setTimeout(() => { review.mutate(decision); onReview?.(task, decision); }, 220);
  };
  const swipeable = task.status === 'review' && !busy && !flying;
  return (
    <li className={`mf-task-card relative flex flex-col gap-1.5 p-3 ${task.status === 'review' ? 'mf-swipe-card' : ''}`}
      style={task.status === 'review' ? {
        transform: flying
          ? `translateX(${flying === 'approve' ? 120 : -120}%) rotate(${flying === 'approve' ? 6 : -6}deg)`
          : `translateX(${dragX}px) rotate(${dragX / 18}deg)`,
        opacity: flying ? 0 : 1,
        transition: dragStart.current !== null && !flying ? 'none' : undefined,
      } : undefined}
      onPointerDown={swipeable ? (e) => { dragStart.current = e.clientX; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } : undefined}
      onPointerMove={swipeable ? (e) => { if (dragStart.current !== null) setDragX(e.clientX - dragStart.current); } : undefined}
      onPointerUp={swipeable ? () => {
        const dx = dragX; dragStart.current = null; setDragX(0);
        if (dx > 90) decide('approve'); else if (dx < -90) decide('reject');
      } : undefined}
      onPointerCancel={swipeable ? () => { dragStart.current = null; setDragX(0); } : undefined}>
      {task.status === 'review' && (
        <>
          <span aria-hidden="true" className="mf-swipe-label mf-swipe-label-approve" style={{ opacity: Math.min(Math.max(dragX / 90, 0), 1) }}>
            {localize('com_ui_context_hub_review_approve')}
          </span>
          <span aria-hidden="true" className="mf-swipe-label mf-swipe-label-reject" style={{ opacity: Math.min(Math.max(-dragX / 90, 0), 1) }}>
            {localize('com_ui_context_hub_review_reject')}
          </span>
        </>
      )}
      <span className="text-text-primary text-sm font-medium">{task.title}</span>
      <span className="mf-mono text-text-tertiary">
        {nameOf(task.assignee)} · {task.id.slice(0, 8)} · {stamp(task.updatedAt)}
      </span>
      {task.detail && <span className="text-text-secondary line-clamp-3 text-xs">{task.detail}</span>}
      {task.handoffs.length > 0 && (
        <span className="text-text-tertiary text-xs">
          {task.handoffs.map((h) => `${nameOf(h.from)} to ${nameOf(h.to)} (${stamp(h.at)})`).join(' · ')}
        </span>
      )}
      {task.dispatch && (
        <span className="bg-surface-secondary text-text-secondary w-fit rounded-full px-2.5 py-1 text-xs">
          {localize('com_ui_context_hub_agents_dispatch_status', { 0: task.dispatch.status })}
          {task.dispatch.error ? ` · ${task.dispatch.error}` : ''}
        </span>
      )}
      {task.result && <span className="text-text-secondary text-xs">{task.result}</span>}
      {task.evidence.length > 0 && (
        <span className="text-text-secondary text-xs">
          {localize('com_ui_context_hub_agents_evidence')}:{' '}
          {task.evidence.map((e) => `${e.label} (${e.detail})`).join('; ')}
        </span>
      )}
      {(task.status === 'todo' || task.status === 'in_progress') && (
        <>
          <Input value={result} onChange={(e) => setResult(e.target.value)}
            placeholder={localize('com_ui_context_hub_agents_result_placeholder')}
            aria-label={localize('com_ui_context_hub_agents_result_placeholder')} />
          <span className="flex gap-1">
            <Input value={evidence} onChange={(e) => setEvidence(e.target.value)}
              placeholder={localize('com_ui_context_hub_agents_evidence_placeholder')}
              aria-label={localize('com_ui_context_hub_agents_evidence_placeholder')} />
            <Button size="sm" variant="outline" disabled={busy || !evidence.trim()}
              onClick={() => { update.mutate({ evidence: { label: 'Evidence', detail: evidence.trim(), by: task.assignee } }); setEvidence(''); }}>
              {localize('com_ui_context_hub_agents_add_evidence')}
            </Button>
          </span>
          <span className="flex flex-wrap gap-1">
            {task.status === 'todo' && (
              <Button size="sm" variant="outline" disabled={busy}
                onClick={() => update.mutate({ status: 'in_progress' })}>
                {localize('com_ui_context_hub_agents_start')}
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={busy}
              onClick={() => dispatch.mutate(undefined as never)}>
              {localize('com_ui_context_hub_agents_dispatch')}
            </Button>
            <Button size="sm" disabled={busy}
              onClick={() => update.mutate({ status: 'review', result: result.trim() || undefined })}>
              {localize('com_ui_context_hub_agents_submit_review')}
            </Button>
            <label className="text-text-tertiary flex items-center gap-1 text-xs">
              {localize('com_ui_context_hub_agents_handoff')}
              <select aria-label={localize('com_ui_context_hub_agents_handoff')} value={task.assignee}
                disabled={busy} onChange={(e) => update.mutate({ assignee: e.target.value })}
                className="border-border-light bg-surface-secondary text-text-primary rounded-full border px-2 py-1 text-xs">
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          </span>
        </>
      )}
      {task.status === 'review' && (
        <>
          <span className="flex gap-1">
            <Button size="sm" disabled={busy || !!flying} onClick={() => decide('approve')}>
              {localize('com_ui_context_hub_review_approve')}
            </Button>
            <Button size="sm" variant="outline" disabled={busy || !!flying} onClick={() => decide('reject')}>
              {localize('com_ui_context_hub_review_reject')}
            </Button>
          </span>
          <span className="text-text-tertiary text-xs">{localize('com_ui_context_hub_agents_swipe_hint')}</span>
        </>
      )}
    </li>
  );
}

/** Agent Network: MindFerry at the center, one identity per agent, a shared
 *  task board with handoffs, evidence on results, and Vincent's review queue. */
export default function HubAgents() {
  const localize = useLocalize();
  const query = useHubAgentNetworkQuery();
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('kem');
  const create = useHubAgentNetworkMutation((vars: { title: string; assignee: string }) =>
    dataService.createHubAgentTask({ ...vars, createdBy: 'vincent' }));
  const [newAgent, setNewAgent] = useState({ name: '', provider: '', connectorType: 'manual', endpoint: '', scope: 'project-updates', requiresReview: true });
  const addAgent = useHubAgentNetworkMutation((vars: typeof newAgent) =>
    dataService.addHubAgent({ id: vars.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name: vars.name, provider: vars.provider, connectorType: vars.connectorType, endpoint: vars.endpoint, scope: vars.scope, canRead: ['kem'], requiresReview: vars.requiresReview }));
  const [lastDecision, setLastDecision] = useState<{ task: THubAgentTask; decision: 'approve' | 'reject' } | null>(null);
  const undo = useHubAgentNetworkMutation((taskId: string) =>
    dataService.updateHubAgentTask(taskId, { status: 'review' }));
  if (query.isLoading) {
    return <div className="flex items-center justify-center py-10"><Spinner className="text-text-secondary h-6 w-6" /></div>;
  }
  if (query.isError || !query.data) {
    return <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_browse_load_error')}</p>;
  }
  const { agents, board, connections, ownerId, tasks, reviewQueue } = query.data;
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const activity = tasks.flatMap((t) => [
    { at: t.createdAt, text: localize('com_ui_context_hub_agents_activity_created', { 0: nameOf(t.createdBy), 1: t.title, 2: nameOf(t.assignee) }) },
    ...t.handoffs.map((h) => ({ at: h.at, text: localize('com_ui_context_hub_agents_activity_handoff', { 0: nameOf(h.from), 1: t.title, 2: nameOf(h.to) }) })),
    ...t.evidence.map((e) => ({ at: e.at, text: localize('com_ui_context_hub_agents_activity_evidence', { 0: nameOf(e.by), 1: t.title, 2: e.detail }) })),
    ...(t.dispatch ? [{ at: t.dispatch.completedAt ?? t.dispatch.sentAt ?? t.dispatch.queuedAt, text: localize('com_ui_context_hub_agents_activity_dispatch', { 0: t.dispatch.status, 1: t.title }) }] : []),
    ...(t.review ? [{ at: t.review.at, text: localize('com_ui_context_hub_agents_activity_review', { 0: localize(t.review.decision === 'approve' ? 'com_ui_context_hub_agents_activity_approved' : 'com_ui_context_hub_agents_activity_rejected'), 1: t.title }) }] : []),
  ]).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  return (
    <div className="mf-rise mf-agents-paper flex flex-col gap-4">
      <p className="text-text-secondary text-xs">{localize('com_ui_context_hub_agents_hint')}</p>
      {lastDecision && (
        <p className="mf-needs-you flex flex-wrap items-center gap-3 px-4 py-3 text-sm" role="status">
          <span>{localize(lastDecision.decision === 'approve'
            ? 'com_ui_context_hub_agents_decision_approved'
            : 'com_ui_context_hub_agents_decision_rejected', { 0: lastDecision.task.title })}</span>
          <Button size="sm" variant="outline" disabled={undo.isLoading}
            onClick={() => { undo.mutate(lastDecision.task.id); setLastDecision(null); }}>
            {localize('com_ui_context_hub_agents_undo')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setLastDecision(null)}>
            {localize('com_ui_context_hub_agents_close')}
          </Button>
        </p>
      )}
      {reviewQueue.length > 0 && (
        <p className="mf-needs-you px-4 py-3 text-sm font-semibold" role="status">
          {localize('com_ui_context_hub_agents_needs_you', { 0: String(reviewQueue.length) })}
        </p>
      )}
      <ul className="mf-stagger grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {agents.map((agent) => <AgentCard key={agent.id} agent={agent} agents={agents} tasks={tasks} ownerId={ownerId} connections={connections ?? []} />)}
      </ul>
      <form className="mf-agent-card flex flex-wrap items-center gap-2 p-4" onSubmit={(e) => { e.preventDefault(); if (!newAgent.name.trim()) return; addAgent.mutate(newAgent); setNewAgent({ name: '', provider: '', connectorType: 'manual', endpoint: '', scope: 'project-updates', requiresReview: true }); }}>
        <strong className="text-text-primary text-sm">Add your agent</strong>
        <Input value={newAgent.name} onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })} placeholder="Agent name" aria-label="Agent name" className="min-w-36 flex-1" />
        <Input value={newAgent.provider} onChange={(e) => setNewAgent({ ...newAgent, provider: e.target.value })} placeholder="Provider / network" aria-label="Provider or network" className="min-w-36 flex-1" />
        <select aria-label="Connector type" value={newAgent.connectorType} onChange={(e) => setNewAgent({ ...newAgent, connectorType: e.target.value })} className="border-border-light bg-surface-secondary text-text-primary rounded-full border px-3 py-1.5 text-sm">
          <option value="manual">Manual</option><option value="webhook">Webhook</option><option value="mcp">MCP</option><option value="api">API</option>
        </select>
        <Input value={newAgent.endpoint} onChange={(e) => setNewAgent({ ...newAgent, endpoint: e.target.value })} placeholder="Endpoint (no credentials)" aria-label="Endpoint, no credentials" className="min-w-44 flex-1" />
        <select aria-label="Sharing scope" value={newAgent.scope} onChange={(e) => setNewAgent({ ...newAgent, scope: e.target.value })} className="border-border-light bg-surface-secondary text-text-primary rounded-full border px-3 py-1.5 text-sm">
          <option value="project-updates">Project updates</option><option value="full">Full context</option><option value="none">Share nothing</option>
        </select>
        <label className="text-text-secondary flex items-center gap-1 text-xs"><input type="checkbox" checked={newAgent.requiresReview} onChange={(e) => setNewAgent({ ...newAgent, requiresReview: e.target.checked })} /> Requires review</label>
        <Button type="submit" size="sm" disabled={addAgent.isLoading || !newAgent.name.trim()}>Add agent</Button>
        <span className="text-text-tertiary w-full text-xs">Anyone can add their own agent here. Connector endpoint is a placeholder only; never paste credentials. Sharing starts with Kem able to read; adjust scope on the card.</span>
      </form>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        create.mutate({ title: title.trim(), assignee }); setTitle('');
      }}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder={localize('com_ui_context_hub_agents_task_title')}
          aria-label={localize('com_ui_context_hub_agents_task_title')} className="min-w-52 flex-1" />
        <select aria-label={localize('com_ui_context_hub_agents_assign')} value={assignee}
          onChange={(e) => setAssignee(e.target.value)}
          className="border-border-light bg-surface-secondary text-text-primary rounded-full border px-3 py-1.5 text-sm">
          {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <Button type="submit" size="sm" disabled={create.isLoading || !title.trim()}>
          {localize('com_ui_context_hub_agents_new_task')}
        </Button>
      </form>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {COLUMNS.map((column) => (
          <section key={column} id={column === 'review' ? 'mf-agents-review' : undefined}
            aria-label={localize(`com_ui_context_hub_agents_board_${column}`)}
            className={`mf-board-col flex flex-col gap-2 p-3 ${column === 'review' && board[column].length > 0 ? 'mf-board-col-needs-you' : ''}`}>
            <h3 className={`${column === 'review' ? 'mf-display text-base' : 'text-sm'} text-text-primary font-semibold`}>
              {localize(`com_ui_context_hub_agents_board_${column}`)}{' '}
              <span className="mf-mono text-text-tertiary font-normal">{board[column].length}</span>
            </h3>
            {board[column].length === 0 ? (
              <p className="text-text-tertiary text-xs">{localize('com_ui_context_hub_agents_empty_column')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {board[column].map((task) => <TaskCard key={task.id} task={task} agents={agents} onReview={(t, decision) => setLastDecision({ task: t, decision })} />)}
              </ul>
            )}
          </section>
        ))}
      </div>
      <section aria-label={localize('com_ui_context_hub_agents_activity')} className="mf-activity pt-3">
        <h3 className="mf-display text-text-primary text-lg font-semibold">{localize('com_ui_context_hub_agents_activity')}</h3>
        {activity.length === 0 ? (
          <p className="text-text-tertiary py-2 text-xs">{localize('com_ui_context_hub_agents_activity_empty')}</p>
        ) : (
          <ul>
            {activity.map((event, i) => (
              <li key={`${event.at}-${i}`} className="flex items-baseline gap-3 px-1 py-2">
                <span className="mf-mono text-text-tertiary shrink-0">{stamp(event.at)}</span>
                <span className="text-text-secondary text-sm">{event.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
