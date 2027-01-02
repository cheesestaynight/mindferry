import { useEffect, useState } from 'react';
import { Input, Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentRoom } from 'librechat-data-provider';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { formatStamp } from '../neon/format';
import { useLocalize } from '~/hooks';
import { agentName } from './model';
import Failed from './Failed';
import { cn } from '~/utils';

/** One project room: its limits, what it is stopped on, its messages, and its settings. */
export default function Room({ room, agents }: { room: THubAgentRoom; agents: THubAgent[] }) {
  const localize = useLocalize();
  const [message, setMessage] = useState('');
  const [split, setSplit] = useState('');
  const [todo, setTodo] = useState('');
  const [leadAgentId, setLeadAgentId] = useState(room.leadAgentId);
  const [members, setMembers] = useState(room.members);
  const [memory, setMemory] = useState(room.sharedMemory?.ref ?? '');
  const [cadence, setCadence] = useState(room.schedule?.cadence ?? '');

  useEffect(() => {
    setLeadAgentId(room.leadAgentId);
    setMembers(room.members);
  }, [room.leadAgentId, room.members]);

  const post = useHubAgentNetworkMutation((text: string) =>
    dataService.postHubAgentRoomMessage(room.id, { from: 'vincent', text }),
  );
  const splitTask = useHubAgentNetworkMutation((title: string) =>
    dataService.splitHubAgentRoomTask(room.id, { title }),
  );
  const update = useHubAgentNetworkMutation(
    (patch: Parameters<typeof dataService.updateHubAgentRoom>[1]) =>
      dataService.updateHubAgentRoom(room.id, patch),
  );

  const busy = post.isLoading || splitTask.isLoading || update.isLoading;
  const overBudget = room.budgetState === 'ask';
  const outOfRounds = room.roundState === 'stopped_review';
  const stopped = overBudget || outOfRounds;
  const projected = room.estimatedTokens + room.usedTokens;
  const percent = Math.min(100, Math.round((projected / Math.max(1, room.tokenBudget)) * 100));

  const changeLead = (nextLead: string) => {
    setLeadAgentId(nextLead);
    setMembers((current) => (current.includes(nextLead) ? current : [nextLead, ...current]));
  };
  const toggleMember = (id: string) => {
    if (id === leadAgentId) {
      return;
    }
    setMembers((current) =>
      current.includes(id) ? current.filter((member) => member !== id) : [...current, id],
    );
  };

  return (
    <li className={cn('nd-panel', stopped && 'nd-live')} aria-label={room.name}>
      <div>
        <h4 className="nd-name">{room.name}</h4>
        <p className="nd-meta">
          <span>{room.project}</span>
          <span>
            {localize('com_ui_context_hub_agents_room_lead', {
              0: agentName(agents, room.leadAgentId),
            })}
          </span>
        </p>
      </div>
      <p className="nd-meta">
        {room.members.map((id) => (
          <span key={id} className={cn('nd-tag', id === room.leadAgentId && 'nd-tag-pink')}>
            @{id}
          </span>
        ))}
      </p>
      <p className="nd-note">
        {localize('com_ui_context_hub_agents_room_budget', {
          0: String(projected),
          1: String(room.tokenBudget),
          2: String(room.estimatedTokens),
          3: String(room.usedTokens),
        })}
        {' · '}
        {localize('com_ui_context_hub_agents_room_rounds', {
          0: String(Math.min(room.round, room.maxRounds)),
          1: String(room.maxRounds),
        })}
      </p>
      <div className={cn('nd-meter', overBudget && 'nd-meter-ask')} aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      {overBudget && (
        <div className="nd-actions" role="alert">
          <span className="nd-pink">{localize('com_ui_context_hub_agents_room_budget_ask')}</span>
          <Button size="sm" disabled={busy} onClick={() => update.mutate({ approveBudget: true })}>
            {localize('com_ui_context_hub_agents_room_approve_budget')}
          </Button>
        </div>
      )}
      {outOfRounds && (
        <div className="nd-actions" role="alert">
          <span className="nd-pink">{localize('com_ui_context_hub_agents_room_stopped')}</span>
          <Button size="sm" disabled={busy} onClick={() => update.mutate({ resume: true })}>
            {localize('com_ui_context_hub_agents_resume')}
          </Button>
        </div>
      )}
      <ul className="nd-stack nd-log" aria-label={localize('com_ui_context_hub_nd_messages')}>
        {room.messages.length === 0 && (
          <li className="nd-note">{localize('com_ui_context_hub_agents_room_no_messages')}</li>
        )}
        {room.messages.map((entry) => (
          <li key={entry.id}>
            <p className="nd-meta">
              <span>{agentName(agents, entry.from)}</span>
              <span>{formatStamp(entry.at)}</span>
              <span>R{entry.round}</span>
            </p>
            <p>{entry.text}</p>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          post.mutate(message.trim(), { onSuccess: () => setMessage('') });
        }}
      >
        <Input
          value={message}
          placeholder={localize('com_ui_context_hub_agents_room_message_placeholder')}
          aria-label={localize('com_ui_context_hub_agents_room_message_placeholder')}
          onChange={(event) => setMessage(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={busy || stopped || message.trim().length === 0}>
          {localize('com_ui_context_hub_agents_room_send')}
        </Button>
      </form>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          splitTask.mutate(split.trim(), { onSuccess: () => setSplit('') });
        }}
      >
        <Input
          value={split}
          placeholder={localize('com_ui_context_hub_agents_room_split_placeholder')}
          aria-label={localize('com_ui_context_hub_agents_room_split_placeholder')}
          onChange={(event) => setSplit(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={busy || stopped || split.trim().length === 0}
        >
          {localize('com_ui_context_hub_agents_room_split')}
        </Button>
      </form>
      <Failed when={post.isError || splitTask.isError || update.isError} />
      <details className="nd-more">
        <summary>{localize('com_ui_context_hub_nd_room_settings')}</summary>
        <div className="nd-stack">
          {room.todos.map((item) => (
            <label key={item.id} className="nd-check">
              <input
                type="checkbox"
                checked={item.done}
                disabled={busy}
                onChange={() => update.mutate({ toggleTodo: item.id })}
              />
              <span className={cn(item.done && 'line-through')}>{item.text}</span>
            </label>
          ))}
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              update.mutate({ addTodo: todo.trim() }, { onSuccess: () => setTodo('') });
            }}
          >
            <Input
              value={todo}
              placeholder={localize('com_ui_context_hub_agents_room_todo_placeholder')}
              aria-label={localize('com_ui_context_hub_agents_room_todo_placeholder')}
              onChange={(event) => setTodo(event.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={busy || todo.trim().length === 0}
            >
              {localize('com_ui_context_hub_agents_room_add_todo')}
            </Button>
          </form>
          {agents.length > 0 && (
            <>
              <label className="nd-field">
                {localize('com_ui_context_hub_agents_room_lead_label')}
                <select
                  className="nd-select"
                  value={leadAgentId}
                  disabled={busy}
                  onChange={(event) => changeLead(event.target.value)}
                >
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="nd-stack">
                <span className="nd-label">{localize('com_ui_context_hub_nd_room_members')}</span>
                <div className="nd-actions">
                  {agents.map((agent) => {
                    const isLead = agent.id === leadAgentId;
                    const selected = isLead || members.includes(agent.id);
                    return (
                      <label
                        key={agent.id}
                        data-selected={selected ? 'true' : undefined}
                        data-lead={isLead ? 'true' : undefined}
                        className={cn('nd-check', 'nd-member-chip')}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={busy || isLead}
                          onChange={() => toggleMember(agent.id)}
                        />
                        <span>{agent.name}</span>
                        {isLead && (
                          <span className="nd-tag nd-tag-pink">
                            {localize('com_ui_context_hub_nd_room_lead_badge')}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}
          <label className="nd-field">
            {localize('com_ui_context_hub_agents_room_memory')}
            <Input
              value={memory}
              placeholder={localize('com_ui_context_hub_agents_room_memory_placeholder')}
              onChange={(event) => setMemory(event.target.value)}
            />
          </label>
          <label className="nd-field">
            {localize('com_ui_context_hub_agents_room_schedule')}
            <Input
              value={cadence}
              placeholder={localize('com_ui_context_hub_agents_room_schedule_placeholder')}
              onChange={(event) => setCadence(event.target.value)}
            />
          </label>
          <div className="nd-actions">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                update.mutate({
                  leadAgentId,
                  members: [...new Set([leadAgentId, ...members])],
                  sharedMemory: memory.trim()
                    ? {
                        title: room.sharedMemory?.title ?? 'Shared memory',
                        ref: memory.trim(),
                      }
                    : undefined,
                  schedule: cadence.trim()
                    ? { ...room.schedule, cadence: cadence.trim() }
                    : undefined,
                })
              }
            >
              {localize('com_ui_context_hub_agents_room_save_settings')}
            </Button>
          </div>
        </div>
      </details>
    </li>
  );
}
