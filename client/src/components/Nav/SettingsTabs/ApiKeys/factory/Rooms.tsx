import { useState } from 'react';
import { Input, Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentRoom } from 'librechat-data-provider';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { Panel } from '../neon/Panel';
import { useLocalize } from '~/hooks';
import Failed from './Failed';
import Room from './Room';

type RoomsProps = { rooms: THubAgentRoom[]; agents: THubAgent[] };

export default function Rooms({ rooms, agents }: RoomsProps) {
  const localize = useLocalize();
  const allIds = agents.map((agent) => agent.id);
  const empty = {
    name: '',
    project: '',
    leadAgentId: agents[0]?.id ?? '',
    members: allIds,
    tokenBudget: '50000',
    maxRounds: '5',
  };
  const [draft, setDraft] = useState(empty);
  const set = (patch: Partial<typeof empty>) => setDraft((current) => ({ ...current, ...patch }));
  const toggleMember = (id: string) => {
    const next = draft.members.includes(id)
      ? draft.members.filter((member) => member !== id)
      : [...draft.members, id];
    set({ members: next });
  };
  const create = useHubAgentNetworkMutation((room: typeof empty) => {
    const chosen = room.members.length > 0 ? room.members : allIds;
    const members = room.leadAgentId ? [...new Set([room.leadAgentId, ...chosen])] : chosen;
    return dataService.createHubAgentRoom({
      name: room.name.trim(),
      project: room.project.trim() || room.name.trim(),
      leadAgentId: room.leadAgentId,
      members,
      tokenBudget: Number(room.tokenBudget) || undefined,
      maxRounds: Number(room.maxRounds) || undefined,
    });
  });

  const haltedCount = rooms.filter(
    (room) => room.budgetState === 'ask' || room.roundState === 'stopped_review',
  ).length;

  return (
    <Panel
      title={localize('com_ui_context_hub_agents_rooms')}
      count={rooms.length}
      live={haltedCount > 0}
    >
      <p className="nd-note">{localize('com_ui_context_hub_agents_rooms_hint')}</p>
      {rooms.length === 0 ? (
        <div className="nd-room-empty">
          <p className="nd-note">{localize('com_ui_context_hub_agents_rooms_empty')}</p>
          {agents.length > 0 && (
            <p className="nd-meta">
              <span>{localize('com_ui_context_hub_nd_room_ready_stations')}</span>
              {agents.map((agent) => (
                <span key={agent.id} className="nd-tag">
                  @{agent.id}
                </span>
              ))}
            </p>
          )}
        </div>
      ) : (
        <ul className="nd-rooms">
          {rooms.map((room) => (
            <Room key={room.id} room={room} agents={agents} />
          ))}
        </ul>
      )}
      <details className="nd-more">
        <summary>
          <span aria-hidden="true">+ </span>
          {localize('com_ui_context_hub_agents_room_create')}
        </summary>
        <form
          className="nd-stack"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(draft, { onSuccess: () => setDraft(empty) });
          }}
        >
          <div className="flex flex-wrap gap-2">
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_room_name')}
              <Input value={draft.name} onChange={(event) => set({ name: event.target.value })} />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_room_project')}
              <Input
                value={draft.project}
                onChange={(event) => set({ project: event.target.value })}
              />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_room_lead_label')}
              <select
                className="nd-select"
                value={draft.leadAgentId}
                onChange={(event) => set({ leadAgentId: event.target.value })}
              >
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_room_budget_label')}
              <Input
                inputMode="numeric"
                value={draft.tokenBudget}
                onChange={(event) => set({ tokenBudget: event.target.value })}
              />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_room_rounds_label')}
              <Input
                inputMode="numeric"
                value={draft.maxRounds}
                onChange={(event) => set({ maxRounds: event.target.value })}
              />
            </label>
          </div>
          {agents.length > 0 && (
            <div className="nd-stack">
              <span className="nd-label">{localize('com_ui_context_hub_nd_room_members')}</span>
              <div className="nd-actions">
                {agents.map((agent) => (
                  <label key={agent.id} className="nd-check">
                    <input
                      type="checkbox"
                      checked={draft.members.includes(agent.id)}
                      onChange={() => toggleMember(agent.id)}
                    />
                    <span>{agent.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <p className="nd-note">{localize('com_ui_context_hub_agents_room_create_hint')}</p>
          <Failed when={create.isError} />
          <div className="nd-actions">
            <Button
              type="submit"
              size="sm"
              disabled={create.isLoading || draft.name.trim().length === 0}
            >
              {localize('com_ui_context_hub_agents_room_create')}
            </Button>
          </div>
        </form>
      </details>
    </Panel>
  );
}
