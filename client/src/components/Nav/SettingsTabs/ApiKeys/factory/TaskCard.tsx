import { useRef, useState } from 'react';
import { Input, Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentRoom, THubAgentTask } from 'librechat-data-provider';
import type { CSSProperties, PointerEvent } from 'react';
import { agentLabel, agentName, MOVE_LABELS, NEXT, PREVIOUS, STATUS_LABELS } from './model';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { formatStamp } from '../neon/format';
import { useLocalize } from '~/hooks';
import Failed from './Failed';
import { cn } from '~/utils';

export type Decision = 'approve' | 'reject';

/** How far, in pixels, a review card is pulled before letting go decides it. */
const SWIPE_DISTANCE = 90;

type TaskCardProps = {
  task: THubAgentTask;
  agents: THubAgent[];
  rooms?: THubAgentRoom[];
  onDecided?: (task: THubAgentTask, decision: Decision) => void;
  onDrag?: (task: THubAgentTask | null) => void;
};

export default function TaskCard({ task, agents, rooms, onDecided, onDrag }: TaskCardProps) {
  const localize = useLocalize();
  const [evidence, setEvidence] = useState('');
  const [result, setResult] = useState(task.result ?? '');
  const [pull, setPull] = useState(0);
  const pullStart = useRef<number | null>(null);
  const update = useHubAgentNetworkMutation(
    (patch: Parameters<typeof dataService.updateHubAgentTask>[1]) =>
      dataService.updateHubAgentTask(task.id, patch),
  );
  const review = useHubAgentNetworkMutation((decision: Decision) =>
    dataService.reviewHubAgentTask(task.id, decision),
  );
  const dispatch = useHubAgentNetworkMutation(() => dataService.dispatchHubAgentTask(task.id));

  const busy = update.isLoading || review.isLoading || dispatch.isLoading;
  const inReview = task.status === 'review';
  const editable = task.status === 'todo' || task.status === 'in_progress';
  const previous = PREVIOUS[task.status];
  const next = NEXT[task.status];
  const assignedAgent = agents.find((agent) => agent.id === task.assignee);
  const taskRoom = task.roomId ? rooms?.find((room) => room.id === task.roomId) : undefined;

  const decide = (decision: Decision) =>
    review.mutate(decision, { onSuccess: () => onDecided?.(task, decision) });

  const endPull = () => {
    pullStart.current = null;
    setPull(0);
  };
  const swipe = {
    onPointerDown: (event: PointerEvent<HTMLLIElement>) => {
      const onControl = (event.target as HTMLElement).closest('a, button, input, select, summary');
      if (busy || onControl != null) {
        return;
      }
      pullStart.current = event.clientX;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLLIElement>) => {
      if (pullStart.current != null) {
        setPull(event.clientX - pullStart.current);
      }
    },
    onPointerUp: () => {
      if (pullStart.current == null) {
        return;
      }
      endPull();
      if (Math.abs(pull) > SWIPE_DISTANCE) {
        decide(pull > 0 ? 'approve' : 'reject');
      }
    },
    onPointerCancel: endPull,
  };

  const move = (status: NonNullable<typeof next>, label: 'back' | 'next') => {
    const name = localize(STATUS_LABELS[status]);
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={`${localize(MOVE_LABELS[label])}: ${task.title} → ${name}`}
        onClick={() =>
          update.mutate(
            status === 'review' ? { status, result: result.trim() || undefined } : { status },
          )
        }
      >
        {label === 'back' ? `← ${name}` : `${name} →`}
      </Button>
    );
  };

  return (
    <li
      draggable={!inReview}
      className={cn('nd-task nd-stack', inReview && 'nd-task-review')}
      style={
        {
          '--nd-agent': assignedAgent?.color,
          transform: pull === 0 ? undefined : `translateX(${pull}px)`,
        } as CSSProperties
      }
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', task.id);
        event.dataTransfer.effectAllowed = 'move';
        onDrag?.(task);
      }}
      onDragEnd={() => onDrag?.(null)}
      {...(inReview ? swipe : {})}
    >
      <h4 className="nd-task-title">{task.title}</h4>
      <p className="nd-meta">
        <span className={cn('nd-tag', inReview && 'nd-tag-pink')}>
          {agentLabel(agents, task.assignee)}
        </span>
        {taskRoom != null && (
          <span className="nd-tag">
            {localize('com_ui_context_hub_nd_room_tag', { 0: taskRoom.name })}
          </span>
        )}
        <span>{formatStamp(task.updatedAt)}</span>
        <span>
          {localize('com_ui_context_hub_agents_evidence_count', {
            0: String(task.evidence.length),
          })}
        </span>
      </p>
      {task.detail && <p className="nd-note line-clamp-3">{task.detail}</p>}
      {task.dispatch != null && (
        <p className={task.dispatch.status === 'failed' ? 'nd-pink' : 'nd-note'}>
          {localize('com_ui_context_hub_agents_dispatch_status', { 0: task.dispatch.status })}
          {task.dispatch.error ? ` · ${task.dispatch.error}` : ''}
        </p>
      )}
      {task.result && <p className="nd-note">{task.result}</p>}
      {task.evidence.length > 0 && (
        <details className="nd-more" open={inReview}>
          <summary>{localize('com_ui_context_hub_agents_evidence')}</summary>
          <ul className="nd-stack">
            {task.evidence.map((item, index) => (
              <li key={`${item.at}-${index}`} className="nd-note">
                <b>{item.label}</b> {item.detail}
              </li>
            ))}
          </ul>
        </details>
      )}
      {inReview && (
        <>
          <div className="nd-actions">
            <Button size="sm" disabled={busy} onClick={() => decide('approve')}>
              {localize('com_ui_context_hub_review_approve')}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('reject')}>
              {localize('com_ui_context_hub_review_reject')}
            </Button>
          </div>
          <p className="nd-meta">{localize('com_ui_context_hub_agents_swipe_hint')}</p>
        </>
      )}
      {(previous != null || next != null) && (
        <div className="nd-actions">
          {previous != null && move(previous, 'back')}
          {next != null && move(next, 'next')}
        </div>
      )}
      <Failed when={update.isError || review.isError || dispatch.isError} />
      {editable && (
        <details className="nd-more">
          <summary>{localize('com_ui_context_hub_nd_task_work')}</summary>
          <div className="nd-stack">
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_result_placeholder')}
              <Input value={result} onChange={(event) => setResult(event.target.value)} />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_evidence')}
              <Input
                value={evidence}
                placeholder={localize('com_ui_context_hub_agents_evidence_placeholder')}
                onChange={(event) => setEvidence(event.target.value)}
              />
            </label>
            <div className="nd-actions">
              <Button
                size="sm"
                variant="outline"
                disabled={busy || evidence.trim().length === 0}
                onClick={() =>
                  update.mutate(
                    { evidence: { label: 'Evidence', detail: evidence.trim(), by: task.assignee } },
                    { onSuccess: () => setEvidence('') },
                  )
                }
              >
                {localize('com_ui_context_hub_agents_add_evidence')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => dispatch.mutate(undefined as never)}
              >
                {localize('com_ui_context_hub_agents_dispatch')}
              </Button>
              {task.status === 'todo' && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    update.mutate({ status: 'review', result: result.trim() || undefined })
                  }
                >
                  {localize('com_ui_context_hub_agents_submit_review')}
                </Button>
              )}
            </div>
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_handoff')}
              <select
                className="nd-select"
                value={task.assignee}
                disabled={busy}
                onChange={(event) => update.mutate({ assignee: event.target.value })}
              >
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </details>
      )}
      {task.handoffs.length > 0 && (
        <p className="nd-meta">
          {task.handoffs.map((handoff, index) => (
            <span key={`${handoff.at}-${index}`}>
              {agentName(agents, handoff.from)} → {agentName(agents, handoff.to)} (
              {formatStamp(handoff.at)})
            </span>
          ))}
        </p>
      )}
    </li>
  );
}
