import { useEffect, useState } from 'react';
import { Input, Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentRoom } from 'librechat-data-provider';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { Panel } from '../neon/Panel';
import { useLocalize } from '~/hooks';
import Failed from './Failed';
import { cn } from '~/utils';
import Room from './Room';

type RoomsProps = { rooms: THubAgentRoom[]; agents: THubAgent[] };

export default function Rooms({ rooms, agents }: RoomsProps) {
  const localize = useLocalize();
  const allIds = agents.map((agent) => agent.id);
  const defaultLead = agents[0]?.id ?? '';
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState({
    name: '',
    project: '',
    leadAgentId: defaultLead,
    members: allIds,
    tokenBudget: '50000',
    maxRounds: '5',
  });

  useEffect(() => {
    setDraft((current) => {
      const lead =
        current.leadAgentId && agents.some((agent) => agent.id === current.leadAgentId)
          ? current.leadAgentId
          : (agents[0]?.id ?? '');
      const known = current.members.filter((id) => agents.some((agent) => agent.id === id));
      const base = known.length > 0 ? known : agents.map((agent) => agent.id);
      const members = lead && !base.includes(lead) ? [lead, ...base] : base;
      return { ...current, leadAgentId: lead, members };
    });
  }, [agents]);

  const set = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));
  const setLead = (leadAgentId: string) =>
    setDraft((current) => ({
      ...current,
      leadAgentId,
      members: current.members.includes(leadAgentId)
        ? current.members
        : [leadAgentId, ...current.members],
    }));
  const toggleMember = (id: string) => {
    if (id === draft.leadAgentId) {
      return;
    }
    const next = draft.members.includes(id)
      ? draft.members.filter((member) => member !== id)
      : [...draft.members, id];
    set({ members: next });
  };

  const create = useHubAgentNetworkMutation(async (room: typeof draft) => {
    const chosen = room.members.length > 0 ? room.members : allIds;
    const members = room.leadAgentId ? [...new Set([room.leadAgentId, ...chosen])] : chosen;
    const res = await dataService.createHubAgentRoom({
      name: room.name.trim(),
      project: room.project.trim() || room.name.trim(),
      leadAgentId: room.leadAgentId,
      members,
      tokenBudget: Number(room.tokenBudget) || undefined,
      maxRounds: Number(room.maxRounds) || undefined,
    });
    setSelectedRoomId(res.room.id);
    return res;
  });

  const activeRoom =
    selectedRoomId != null ? rooms.find((room) => room.id === selectedRoomId) : undefined;
  const shownRooms = activeRoom ? [activeRoom] : rooms;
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
      {rooms.length > 0 && (
        <div
          className="nd-room-tabs"
          role="group"
          aria-label={localize('com_ui_context_hub_nd_rooms_select')}
        >
          <button
            type="button"
            className="nd-room-tab"
            aria-pressed={activeRoom == null}
            onClick={() => setSelectedRoomId(null)}
          >
            {localize('com_ui_context_hub_nd_rooms_all', { 0: rooms.length })}
          </button>
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              className="nd-room-tab"
              aria-pressed={activeRoom?.id === room.id}
              onClick={() => setSelectedRoomId(room.id)}
            >
              {room.name}
            </button>
          ))}
        </div>
      )}
      {rooms.length === 0 ? (
        <div className="nd-room-empty">
          <p className="nd-note">{localize('com_ui_context_hub_agents_rooms_empty')}</p>
          {agents.length > 0 && (
            <div className="nd-meta">
              <span>{localize('com_ui_context_hub_nd_room_ready_stations')}</span>
              {agents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  className="nd-room-tab"
                  onClick={() => {
                    setLead(agent.id);
                    setCreateOpen(true);
                  }}
                >
                  @{agent.id}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <ul className="nd-rooms">
          {shownRooms.map((room) => (
            <Room key={room.id} room={room} agents={agents} />
          ))}
        </ul>
      )}
      <details
        className="nd-more"
        open={createOpen}
        onToggle={(event) => setCreateOpen(event.currentTarget.open)}
      >
        <summary>
          <span aria-hidden="true">+ </span>
          {localize('com_ui_context_hub_agents_room_create')}
        </summary>
        <form
          className="nd-stack"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(draft, {
              onSuccess: () => {
                setDraft({
                  name: '',
                  project: '',
                  leadAgentId: defaultLead,
                  members: allIds,
                  tokenBudget: '50000',
                  maxRounds: '5',
                });
              },
            });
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
                onChange={(event) => setLead(event.target.value)}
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
              <div className="nd-actions">
                <span className="nd-label">{localize('com_ui_context_hub_nd_room_members')}</span>
                {draft.members.length < agents.length && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => set({ members: allIds })}
                  >
                    {localize('com_ui_context_hub_nd_rooms_select_all_stations')}
                  </Button>
                )}
              </div>
              <div className="nd-actions">
                {agents.map((agent) => {
                  const isLead = agent.id === draft.leadAgentId;
                  const selected = isLead || draft.members.includes(agent.id);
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
                        disabled={isLead}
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
