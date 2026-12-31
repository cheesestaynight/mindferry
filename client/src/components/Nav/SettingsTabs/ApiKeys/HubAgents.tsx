import { useRef, useState } from 'react';
import { Button, Input, Spinner } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentConnection, THubAgentRoom, THubAgentTask, THubAgentTaskStatus } from 'librechat-data-provider';
import { useHubAgentNetworkQuery, useHubAgentNetworkMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

const COLUMNS: THubAgentTaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
const NEXT: Partial<Record<THubAgentTaskStatus, THubAgentTaskStatus>> = { todo: 'in_progress', in_progress: 'review', rejected: 'todo' };
const PREV: Partial<Record<THubAgentTaskStatus, THubAgentTaskStatus>> = { in_progress: 'todo', done: 'review' };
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

function AgentCard({ agent, agents, tasks, ownerId, connections, station }: {
  agent: THubAgent; agents: THubAgent[]; tasks: THubAgentTask[]; ownerId: string; connections: THubAgentConnection[]; station: number;
}) {
  const localize = useLocalize();
  const [showProfile, setShowProfile] = useState(false);
  const rules = useHubAgentNetworkMutation((scope: THubAgent['sharing']['scope']) =>
    dataService.updateHubAgentRules(agent.id, { scope }));
  const visibility = useHubAgentNetworkMutation((v: 'public' | 'private') =>
    dataService.updateHubAgentRules(agent.id, { profile: { visibility: v } }));
  const pause = useHubAgentNetworkMutation((status: THubAgent['status']) =>
    dataService.updateHubAgentRules(agent.id, { status }));
  const [rulesText, setRulesText] = useState(agent.rules ?? '');
  const [skillsText, setSkillsText] = useState((agent.skills ?? []).join(', '));
  const saveRules = useHubAgentNetworkMutation(() =>
    dataService.updateHubAgentRules(agent.id, { rules: rulesText.trim(),
      skills: skillsText.split(',').map((v) => v.trim()).filter(Boolean) }));
  const mine = tasks.filter((t) => t.assignee === agent.id);
  const nowTask = mine.find((t) => t.status === 'in_progress') ?? mine.find((t) => t.status === 'review');
  const reviewCount = mine.filter((t) => t.status === 'review').length;
  const paused = agent.status !== 'online';
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const p = agent.profile;
  const count = connections.filter((c) => c.agentId === agent.id).length;
  return (
    <li className="mf-agent-card mf-station flex flex-col gap-3 p-5" style={{ borderLeftColor: agent.color }}>
      <span className="mf-factory-label">{localize('com_ui_context_hub_agents_station', { 0: String(station + 1).padStart(2, '0') })} · {agent.status}</span>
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
      <span className="flex flex-col gap-1.5">
        <Input value={rulesText} onChange={(e) => setRulesText(e.target.value)}
          placeholder={localize('com_ui_context_hub_agents_rules_placeholder')}
          aria-label={`${agent.name} ${localize('com_ui_context_hub_agents_rules')}`} />
        <span className="flex gap-1.5">
          <Input value={skillsText} onChange={(e) => setSkillsText(e.target.value)}
            placeholder={localize('com_ui_context_hub_agents_skills_placeholder')}
            aria-label={`${agent.name} ${localize('com_ui_context_hub_agents_skills')}`} className="flex-1" />
          <Button size="sm" variant="outline" disabled={saveRules.isLoading}
            onClick={() => saveRules.mutate(undefined as never)}>
            {localize('com_ui_context_hub_agents_save_rules')}
          </Button>
        </span>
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
    <li draggable={task.status !== 'review'} onDragStart={(e) => { e.dataTransfer.setData('text/plain', task.id); e.dataTransfer.effectAllowed = 'move'; }} className={`mf-task-card relative flex flex-col gap-1.5 p-3 ${task.status === 'review' ? 'mf-swipe-card' : ''}`}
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
        {nameOf(task.assignee)}{agents.find((a) => a.id === task.assignee)?.provider ? ` / ${agents.find((a) => a.id === task.assignee)?.provider}` : ''} · {stamp(task.updatedAt)} · {localize('com_ui_context_hub_agents_evidence_count', { 0: String(task.evidence.length) })}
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
      {(PREV[task.status] || NEXT[task.status]) && (
        <span className="flex gap-1">
          {PREV[task.status] && <Button size="sm" variant="outline" disabled={busy} aria-label={`${localize('com_ui_context_hub_agents_move_back')} ${task.title}`} onClick={() => update.mutate({ status: PREV[task.status] })}>{'←'} {localize(`com_ui_context_hub_agents_board_${PREV[task.status]}`)}</Button>}
          {NEXT[task.status] && <Button size="sm" variant="outline" disabled={busy} aria-label={`${localize('com_ui_context_hub_agents_move_next')} ${task.title}`} onClick={() => update.mutate({ status: NEXT[task.status] })}>{localize(`com_ui_context_hub_agents_board_${NEXT[task.status]}`)} {'→'}</Button>}
        </span>
      )}
    </li>
  );
}


function RoomPanel({ room, agents }: { room: THubAgentRoom; agents: THubAgent[] }) {
  const localize = useLocalize();
  const [message, setMessage] = useState('');
  const [splitTitle, setSplitTitle] = useState('');
  const [todo, setTodo] = useState('');
  const [memoryRef, setMemoryRef] = useState(room.sharedMemory?.ref ?? '');
  const [cadence, setCadence] = useState(room.schedule?.cadence ?? '');
  const [error, setError] = useState('');
  const nameOf = (id: string) => id === 'vincent' ? 'Vincent' : agents.find((a) => a.id === id)?.name ?? id;
  const projected = room.estimatedTokens + room.usedTokens;
  const pct = Math.min(100, Math.round((projected / Math.max(1, room.tokenBudget)) * 100));
  const wrap = (fn: () => Promise<unknown>) => async () => {
    setError('');
    try { await fn(); } catch { setError(localize('com_ui_context_hub_agents_room_halted')); }
  };
  const post = useHubAgentNetworkMutation((text: string) => dataService.postHubAgentRoomMessage(room.id, { from: 'vincent', text }));
  const split = useHubAgentNetworkMutation((title: string) => dataService.splitHubAgentRoomTask(room.id, { title }));
  const patch = useHubAgentNetworkMutation((vars: Parameters<typeof dataService.updateHubAgentRoom>[1]) =>
    dataService.updateHubAgentRoom(room.id, vars));
  const busy = post.isLoading || split.isLoading || patch.isLoading;
  return (
    <li className="mf-agent-card flex flex-col gap-3 p-5">
      <span className="flex flex-wrap items-baseline gap-2">
        <span className="mf-agent-name">{room.name}</span>
        <span className="mf-mono text-text-tertiary">{room.project}</span>
        <span className="text-text-tertiary ml-auto text-xs">
          {localize('com_ui_context_hub_agents_room_lead', { 0: nameOf(room.leadAgentId) })}
        </span>
      </span>
      <span className="flex flex-wrap gap-1.5">
        {room.members.map((id) => (
          <span key={id} className="bg-surface-primary text-text-secondary rounded-full px-2.5 py-1 text-xs">
            @{id}{id === room.leadAgentId ? ' (lead)' : ''}
          </span>
        ))}
      </span>
      <span className="text-text-secondary text-xs">
        {localize('com_ui_context_hub_agents_room_budget', { 0: String(projected), 1: String(room.tokenBudget), 2: String(room.estimatedTokens), 3: String(room.usedTokens) })}
        {' · '}{localize('com_ui_context_hub_agents_room_rounds', { 0: String(Math.min(room.round, room.maxRounds)), 1: String(room.maxRounds) })}
      </span>
      <span className="bg-surface-primary block h-2 overflow-hidden rounded-full" aria-hidden="true">
        <span className={`block h-full rounded-full ${room.budgetState === 'ask' ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
      </span>
      {room.budgetState === 'ask' && (
        <span className="mf-needs-you flex flex-wrap items-center gap-2 px-3 py-2 text-sm" role="alert">
          {localize('com_ui_context_hub_agents_room_budget_ask')}
          <Button size="sm" disabled={busy} onClick={() => patch.mutate({ approveBudget: true })}>
            {localize('com_ui_context_hub_agents_room_approve_budget')}
          </Button>
        </span>
      )}
      {room.roundState === 'stopped_review' && (
        <span className="mf-needs-you flex flex-wrap items-center gap-2 px-3 py-2 text-sm" role="alert">
          {localize('com_ui_context_hub_agents_room_stopped')}
          <Button size="sm" disabled={busy} onClick={() => patch.mutate({ resume: true })}>
            {localize('com_ui_context_hub_agents_resume')}
          </Button>
        </span>
      )}
      {error && <span className="text-sm text-amber-600" role="alert">{error}</span>}
      <span className="flex flex-wrap gap-1.5">
        <Input value={memoryRef} onChange={(e) => setMemoryRef(e.target.value)}
          placeholder={localize('com_ui_context_hub_agents_room_memory_placeholder')}
          aria-label={localize('com_ui_context_hub_agents_room_memory')} className="min-w-44 flex-1" />
        <Input value={cadence} onChange={(e) => setCadence(e.target.value)}
          placeholder={localize('com_ui_context_hub_agents_room_schedule_placeholder')}
          aria-label={localize('com_ui_context_hub_agents_room_schedule')} className="min-w-36 flex-1" />
        <Button size="sm" variant="outline" disabled={busy} onClick={() => patch.mutate({
          sharedMemory: memoryRef.trim() ? { title: 'Shared memory', ref: memoryRef.trim() } : undefined,
          schedule: cadence.trim() ? { cadence: cadence.trim() } : undefined,
        })}>{localize('com_ui_context_hub_agents_room_save_settings')}</Button>
      </span>
      {room.sharedMemory && (
        <span className="text-text-tertiary text-xs">
          {localize('com_ui_context_hub_agents_room_memory')}: {room.sharedMemory.title} · {room.sharedMemory.ref}
        </span>
      )}
      <span className="flex flex-col gap-1">
        {room.todos.map((t) => (
          <label key={t.id} className="text-text-secondary flex items-center gap-2 text-sm">
            <input type="checkbox" checked={t.done} disabled={busy}
              onChange={() => patch.mutate({ toggleTodo: t.id })} />
            <span className={t.done ? 'line-through opacity-60' : ''}>{t.text}</span>
          </label>
        ))}
        <span className="flex gap-1.5">
          <Input value={todo} onChange={(e) => setTodo(e.target.value)}
            placeholder={localize('com_ui_context_hub_agents_room_todo_placeholder')}
            aria-label={localize('com_ui_context_hub_agents_room_todo_placeholder')} className="flex-1" />
          <Button size="sm" variant="outline" disabled={busy || !todo.trim()}
            onClick={() => { patch.mutate({ addTodo: todo.trim() }); setTodo(''); }}>
            {localize('com_ui_context_hub_agents_room_add_todo')}
          </Button>
        </span>
      </span>
      <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto" aria-label={room.name}>
        {room.messages.length === 0 && (
          <li className="text-text-tertiary text-xs">{localize('com_ui_context_hub_agents_room_no_messages')}</li>
        )}
        {room.messages.map((m) => (
          <li key={m.id} className="bg-surface-secondary rounded-2xl px-3 py-2">
            <span className="mf-mono text-text-tertiary block">
              {nameOf(m.from)} · {stamp(m.at)} · R{m.round}{m.mentions.length ? ` · ${m.mentions.map((id) => `@${id}`).join(' ')}` : ''}
            </span>
            <span className="text-text-secondary text-sm">{m.text}</span>
          </li>
        ))}
      </ul>
      <form className="flex gap-1.5" onSubmit={(e) => {
        e.preventDefault();
        if (!message.trim()) return;
        const text = message.trim(); setMessage('');
        void wrap(async () => { await post.mutateAsync(text); })();
      }}>
        <Input value={message} onChange={(e) => setMessage(e.target.value)}
          placeholder={localize('com_ui_context_hub_agents_room_message_placeholder')}
          aria-label={localize('com_ui_context_hub_agents_room_message_placeholder')} className="flex-1" />
        <Button type="submit" size="sm" disabled={busy || !message.trim()}>
          {localize('com_ui_context_hub_agents_room_send')}
        </Button>
      </form>
      <form className="flex gap-1.5" onSubmit={(e) => {
        e.preventDefault();
        if (!splitTitle.trim()) return;
        const title = splitTitle.trim(); setSplitTitle('');
        void wrap(async () => { await split.mutateAsync(title); })();
      }}>
        <Input value={splitTitle} onChange={(e) => setSplitTitle(e.target.value)}
          placeholder={localize('com_ui_context_hub_agents_room_split_placeholder')}
          aria-label={localize('com_ui_context_hub_agents_room_split_placeholder')} className="flex-1" />
        <Button type="submit" size="sm" variant="outline" disabled={busy || !splitTitle.trim()}>
          {localize('com_ui_context_hub_agents_room_split')}
        </Button>
      </form>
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
  const [newRoom, setNewRoom] = useState({ name: '', project: '', leadAgentId: 'kem', tokenBudget: '50000', maxRounds: '5' });
  const createRoom = useHubAgentNetworkMutation((vars: typeof newRoom) =>
    dataService.createHubAgentRoom({ name: vars.name, project: vars.project || vars.name,
      leadAgentId: vars.leadAgentId, members: (query.data?.agents ?? []).map((a) => a.id),
      tokenBudget: Number(vars.tokenBudget) || undefined, maxRounds: Number(vars.maxRounds) || undefined }));
  const moveTask = useHubAgentNetworkMutation((vars: { id: string; status: THubAgentTaskStatus }) =>
    dataService.updateHubAgentTask(vars.id, { status: vars.status }));
  const undo = useHubAgentNetworkMutation((taskId: string) =>
    dataService.updateHubAgentTask(taskId, { status: 'review' }));
  if (query.isLoading) {
    return <div className="flex items-center justify-center py-10"><Spinner className="text-text-secondary h-6 w-6" /></div>;
  }
  if (query.isError || !query.data) {
    return <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_browse_load_error')}</p>;
  }
  const { agents, board, connections, ownerId, tasks, reviewQueue, rooms } = query.data;
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const activity = tasks.flatMap((t) => [
    { at: t.createdAt, text: localize('com_ui_context_hub_agents_activity_created', { 0: nameOf(t.createdBy), 1: t.title, 2: nameOf(t.assignee) }) },
    ...t.handoffs.map((h) => ({ at: h.at, text: localize('com_ui_context_hub_agents_activity_handoff', { 0: nameOf(h.from), 1: t.title, 2: nameOf(h.to) }) })),
    ...t.evidence.map((e) => ({ at: e.at, text: localize('com_ui_context_hub_agents_activity_evidence', { 0: nameOf(e.by), 1: t.title, 2: e.detail }) })),
    ...(t.dispatch ? [{ at: t.dispatch.completedAt ?? t.dispatch.sentAt ?? t.dispatch.queuedAt, text: localize('com_ui_context_hub_agents_activity_dispatch', { 0: t.dispatch.status, 1: t.title }) }] : []),
    ...(t.review ? [{ at: t.review.at, text: localize('com_ui_context_hub_agents_activity_review', { 0: localize(t.review.decision === 'approve' ? 'com_ui_context_hub_agents_activity_approved' : 'com_ui_context_hub_agents_activity_rejected'), 1: t.title }) }] : []),
  ]).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  return (
    <div className="mf-rise nd mf-factory flex flex-col gap-4">
      <header className="nd-header">
        <div>
          <h2 className="nd-brand">AGENT <span>/</span> FACTORY</h2>
          <p className="nd-sub">{localize('com_ui_context_hub_agents_hint')}</p>
        </div>
        <dl className="nd-stats">
          <div><dt>{localize('com_ui_context_hub_agents_stat_agents')}</dt><dd>{agents.length}</dd></div>
          <div><dt>{localize('com_ui_context_hub_agents_stat_tasks')}</dt><dd>{tasks.length}</dd></div>
          <div><dt>{localize('com_ui_context_hub_agents_board_review')}</dt><dd>{board.review.length}</dd></div>
          <div><dt>{localize('com_ui_context_hub_agents_board_done')}</dt><dd>{board.done.length}</dd></div>
        </dl>
      </header>
      <div className="nd-rule" aria-hidden="true" />
      <ol className="mf-pipeline" aria-label={localize('com_ui_context_hub_agents_pipeline')}>
        {[
          ['INGEST', tasks.length], ['TRIAGE', board.todo.length], ['BUILD', board.in_progress.length],
          ['REVIEW', board.review.length], ['SHIP', board.done.length],
        ].map(([label, count]) => (
          <li key={label} className={label === 'REVIEW' && board.review.length > 0 ? 'mf-pipe-live' : ''}>
            <span>{label}</span><strong>{count}</strong>
          </li>
        ))}
      </ol>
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
        {agents.map((agent, i) => <AgentCard key={agent.id} agent={agent} agents={agents} tasks={tasks} ownerId={ownerId} connections={connections ?? []} station={i} />)}
      </ul>
      <section aria-label={localize('com_ui_context_hub_agents_rooms')} className="flex flex-col gap-3">
        <h3 className="mf-display text-text-primary text-lg font-semibold">{localize('com_ui_context_hub_agents_rooms')}</h3>
        <p className="text-text-tertiary text-xs">{localize('com_ui_context_hub_agents_rooms_hint')}</p>
        <form className="mf-agent-card flex flex-wrap items-center gap-2 p-4" onSubmit={(e) => {
          e.preventDefault();
          if (!newRoom.name.trim()) return;
          createRoom.mutate({ ...newRoom, name: newRoom.name.trim() });
          setNewRoom({ name: '', project: '', leadAgentId: 'kem', tokenBudget: '50000', maxRounds: '5' });
        }}>
          <Input value={newRoom.name} onChange={(e) => setNewRoom({ ...newRoom, name: e.target.value })}
            placeholder={localize('com_ui_context_hub_agents_room_name')}
            aria-label={localize('com_ui_context_hub_agents_room_name')} className="min-w-40 flex-1" />
          <Input value={newRoom.project} onChange={(e) => setNewRoom({ ...newRoom, project: e.target.value })}
            placeholder={localize('com_ui_context_hub_agents_room_project')}
            aria-label={localize('com_ui_context_hub_agents_room_project')} className="min-w-32 flex-1" />
          <select aria-label={localize('com_ui_context_hub_agents_room_lead_label')} value={newRoom.leadAgentId}
            onChange={(e) => setNewRoom({ ...newRoom, leadAgentId: e.target.value })}
            className="border-border-light bg-surface-secondary text-text-primary rounded-full border px-3 py-1.5 text-sm">
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <Input value={newRoom.tokenBudget} onChange={(e) => setNewRoom({ ...newRoom, tokenBudget: e.target.value })}
            inputMode="numeric" aria-label={localize('com_ui_context_hub_agents_room_budget_label')} className="w-28" />
          <Input value={newRoom.maxRounds} onChange={(e) => setNewRoom({ ...newRoom, maxRounds: e.target.value })}
            inputMode="numeric" aria-label={localize('com_ui_context_hub_agents_room_rounds_label')} className="w-20" />
          <Button type="submit" size="sm" disabled={createRoom.isLoading || !newRoom.name.trim()}>
            {localize('com_ui_context_hub_agents_room_create')}
          </Button>
          <span className="text-text-tertiary w-full text-xs">{localize('com_ui_context_hub_agents_room_create_hint')}</span>
        </form>
        {(rooms ?? []).length === 0 ? (
          <p className="text-text-tertiary text-xs">{localize('com_ui_context_hub_agents_rooms_empty')}</p>
        ) : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {(rooms ?? []).map((room) => <RoomPanel key={room.id} room={room} agents={agents} />)}
          </ul>
        )}
      </section>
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
      <div className="mf-kanban grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((column) => (
          <section key={column} id={column === 'review' ? 'mf-agents-review' : undefined}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); const t = tasks.find((x) => x.id === id); if (t && t.status !== column && t.status !== 'review' && column !== 'done') moveTask.mutate({ id, status: column }); }}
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
      {board.rejected.length > 0 && (
        <section aria-label={localize('com_ui_context_hub_agents_board_rejected')} className="mf-board-col p-3">
          <h3 className="mf-factory-label">{localize('com_ui_context_hub_agents_board_rejected')} {board.rejected.length}</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {board.rejected.map((task) => <TaskCard key={task.id} task={task} agents={agents} />)}
          </ul>
        </section>
      )}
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
