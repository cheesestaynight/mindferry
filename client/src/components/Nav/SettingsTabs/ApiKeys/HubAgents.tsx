import { useState } from 'react';
import { Button, Input, Spinner } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentTask, THubAgentTaskStatus } from 'librechat-data-provider';
import { useHubAgentNetworkQuery, useHubAgentNetworkMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

const COLUMNS: THubAgentTaskStatus[] = ['todo', 'in_progress', 'review', 'done', 'rejected'];
const SCOPE_KEYS: Record<THubAgent['sharing']['scope'], string> = {
  'project-updates': 'com_ui_context_hub_agents_scope_project',
  full: 'com_ui_context_hub_agents_scope_full',
  none: 'com_ui_context_hub_agents_scope_none',
};

function AgentCard({ agent, agents }: { agent: THubAgent; agents: THubAgent[] }) {
  const localize = useLocalize();
  const rules = useHubAgentNetworkMutation((scope: THubAgent['sharing']['scope']) =>
    dataService.updateHubAgentRules(agent.id, { scope }));
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  return (
    <li className="mf-lift border-border-light bg-surface-secondary flex flex-col gap-1.5 rounded-3xl border p-4 shadow-sm">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full" style={{ background: agent.color }} />
        <span className="text-text-primary text-sm font-semibold">{agent.name}</span>
        <span className="text-text-tertiary text-xs">{agent.status}</span>
      </span>
      <span className="text-text-secondary text-xs">{agent.role}</span>
      <span className="text-text-tertiary text-xs">
        {localize('com_ui_context_hub_agents_sharing', {
          0: localize(SCOPE_KEYS[agent.sharing.scope]),
          1: agent.sharing.canRead.map(nameOf).join(', ') || 'none',
          2: localize(agent.sharing.requiresReview
            ? 'com_ui_context_hub_agents_review_required'
            : 'com_ui_context_hub_agents_review_optional'),
        })}
      </span>
      <span className="flex gap-1" role="group" aria-label={`${agent.name} sharing scope`}>
        {(Object.keys(SCOPE_KEYS) as Array<THubAgent['sharing']['scope']>).map((scope) => (
          <Button key={scope} size="sm" variant={agent.sharing.scope === scope ? 'default' : 'outline'}
            disabled={rules.isLoading} onClick={() => rules.mutate(scope)}>
            {localize(SCOPE_KEYS[scope])}
          </Button>
        ))}
      </span>
    </li>
  );
}

function TaskCard({ task, agents }: { task: THubAgentTask; agents: THubAgent[] }) {
  const localize = useLocalize();
  const [evidence, setEvidence] = useState('');
  const [result, setResult] = useState(task.result ?? '');
  const update = useHubAgentNetworkMutation(
    (patch: Parameters<typeof dataService.updateHubAgentTask>[1]) =>
      dataService.updateHubAgentTask(task.id, patch));
  const review = useHubAgentNetworkMutation((decision: 'approve' | 'reject') =>
    dataService.reviewHubAgentTask(task.id, decision));
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const busy = update.isLoading || review.isLoading;
  return (
    <li className="border-border-light bg-surface-primary flex flex-col gap-1.5 rounded-2xl border p-3 shadow-sm">
      <span className="text-text-primary text-sm font-medium">{task.title}</span>
      <span className="text-text-tertiary text-xs">
        {nameOf(task.assignee)} · {new Date(task.updatedAt).toLocaleString()}
      </span>
      {task.detail && <span className="text-text-secondary line-clamp-3 text-xs">{task.detail}</span>}
      {task.handoffs.length > 0 && (
        <span className="text-text-tertiary text-xs">
          {task.handoffs.map((h) => `${nameOf(h.from)} to ${nameOf(h.to)}`).join(' · ')}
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
        <span className="flex gap-1">
          <Button size="sm" disabled={busy} onClick={() => review.mutate('approve')}>
            {localize('com_ui_context_hub_review_approve')}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => review.mutate('reject')}>
            {localize('com_ui_context_hub_review_reject')}
          </Button>
        </span>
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
  if (query.isLoading) {
    return <div className="flex items-center justify-center py-10"><Spinner className="text-text-secondary h-6 w-6" /></div>;
  }
  if (query.isError || !query.data) {
    return <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_browse_load_error')}</p>;
  }
  const { agents, board } = query.data;
  return (
    <div className="mf-rise flex flex-col gap-4">
      <p className="text-text-secondary text-xs">{localize('com_ui_context_hub_agents_hint')}</p>
      <ul className="mf-stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {agents.map((agent) => <AgentCard key={agent.id} agent={agent} agents={agents} />)}
      </ul>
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
          <section key={column} aria-label={localize(`com_ui_context_hub_agents_board_${column}`)}
            className="bg-surface-secondary flex flex-col gap-2 rounded-3xl p-3">
            <h3 className="text-text-primary text-sm font-semibold">
              {localize(`com_ui_context_hub_agents_board_${column}`)}{' '}
              <span className="text-text-tertiary text-xs font-normal">{board[column].length}</span>
            </h3>
            {board[column].length === 0 ? (
              <p className="text-text-tertiary text-xs">{localize('com_ui_context_hub_agents_empty_column')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {board[column].map((task) => <TaskCard key={task.id} task={task} agents={agents} />)}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
