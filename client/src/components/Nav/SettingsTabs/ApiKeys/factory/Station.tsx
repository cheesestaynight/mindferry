import { useState } from 'react';
import { Input, Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type {
  THubAgent,
  THubAgentRoom,
  THubAgentTask,
  THubAgentConnection,
} from 'librechat-data-provider';
import type { CSSProperties } from 'react';
import type { TranslationKeys } from '~/hooks';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { formatStamp } from '../neon/format';
import { useLocalize } from '~/hooks';
import { agentName } from './model';
import Profile from './Profile';
import Failed from './Failed';
import { cn } from '~/utils';

type Scope = THubAgent['sharing']['scope'];

export const SCOPES: Array<{ scope: Scope; label: TranslationKeys }> = [
  { scope: 'project-updates', label: 'com_ui_context_hub_agents_scope_project' },
  { scope: 'full', label: 'com_ui_context_hub_agents_scope_full' },
  { scope: 'none', label: 'com_ui_context_hub_agents_scope_none' },
];

type StationProps = {
  agent: THubAgent;
  agents: THubAgent[];
  rooms: THubAgentRoom[];
  /** Tasks assigned to this agent. */
  tasks: THubAgentTask[];
  connections: THubAgentConnection[];
  ownerId: string;
  position: number;
  onReview: () => void;
};

/** One agent's place on the factory floor: what it is doing now, and the rules it works under. */
export default function Station({
  agent,
  agents,
  rooms,
  tasks,
  connections,
  ownerId,
  position,
  onReview,
}: StationProps) {
  const localize = useLocalize();
  const [showProfile, setShowProfile] = useState(false);
  const [rules, setRules] = useState(agent.rules ?? '');
  const [skills, setSkills] = useState((agent.skills ?? []).join(', '));
  const update = useHubAgentNetworkMutation(
    (patch: Parameters<typeof dataService.updateHubAgentRules>[1]) =>
      dataService.updateHubAgentRules(agent.id, patch),
  );

  const building = tasks.filter((task) => task.status === 'in_progress');
  const review = tasks.filter((task) => task.status === 'review');
  const waiting = tasks.filter((task) => task.status === 'todo');
  const memberRooms = rooms.filter((room) => room.members.includes(agent.id));
  const agentSkills = agent.skills ?? [];
  const current = building[0] ?? review[0];
  const online = agent.status === 'online';
  const isPublic = agent.profile?.visibility === 'public';
  const gated = agent.sharing.requiresReview;

  const now = () => {
    if (!online) {
      return localize('com_ui_context_hub_agents_now_paused');
    }
    return current == null
      ? localize('com_ui_context_hub_agents_now_idle')
      : localize('com_ui_context_hub_agents_now', { 0: current.title });
  };

  return (
    <li
      className={cn('nd-panel nd-station', review.length > 0 && 'nd-station-live')}
      style={{ '--nd-agent': agent.color } as CSSProperties}
      aria-label={agent.name}
    >
      <p className="nd-meta">
        <span className="nd-label">
          {localize('com_ui_context_hub_agents_station', {
            0: String(position + 1).padStart(2, '0'),
          })}
        </span>
        <span className="nd-status ml-auto" data-on={online}>
          {agent.status}
        </span>
      </p>
      <div className="flex min-w-0 items-center gap-3">
        <span className="nd-avatar" aria-hidden="true">
          {agent.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <h3 className="nd-name">{agent.name}</h3>
          {agent.provider && (
            <p className="nd-meta">
              {agent.provider}
              {agent.connector ? ` · ${agent.connector.type}` : ''}
            </p>
          )}
        </div>
      </div>
      <p className="nd-note">{agent.role}</p>
      {(agentSkills.length > 0 || memberRooms.length > 0) && (
        <p className="nd-meta">
          {agentSkills.slice(0, 4).map((skill) => (
            <span key={skill} className="nd-tag">
              {skill}
            </span>
          ))}
          {memberRooms.map((room) => (
            <span key={room.id} className="nd-tag nd-tag-pink">
              {localize('com_ui_context_hub_nd_room_tag', { 0: room.name })}
            </span>
          ))}
        </p>
      )}
      <div className="nd-station-foot">
        <p className="nd-station-now" aria-live="polite">
          {now()}
        </p>
        <p className="nd-meta">
          {online && current != null && <span>{formatStamp(current.updatedAt)}</span>}
          <span>
            {localize('com_ui_context_hub_nd_station_load', {
              0: waiting.length,
              1: building.length,
              2: review.length,
            })}
          </span>
          <span className={cn('nd-tag', gated && 'nd-tag-pink')}>
            {localize(gated ? 'com_ui_context_hub_nd_gate_on' : 'com_ui_context_hub_nd_gate_off')}
          </span>
        </p>
        <div className="nd-actions">
          <Button
            size="sm"
            variant="outline"
            disabled={update.isLoading}
            onClick={() => update.mutate({ status: online ? 'idle' : 'online' })}
          >
            {localize(
              online ? 'com_ui_context_hub_agents_pause' : 'com_ui_context_hub_agents_resume',
            )}
          </Button>
          {review.length > 0 && (
            <Button size="sm" onClick={onReview}>
              {localize('com_ui_context_hub_agents_review_count', { 0: String(review.length) })}
            </Button>
          )}
        </div>
        <Failed when={update.isError} />
        <details className="nd-more">
          <summary>{localize('com_ui_context_hub_nd_station_settings')}</summary>
          <div className="nd-stack">
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_rules')}
              <Input
                value={rules}
                placeholder={localize('com_ui_context_hub_agents_rules_placeholder')}
                onChange={(event) => setRules(event.target.value)}
              />
            </label>
            <label className="nd-field">
              {localize('com_ui_context_hub_agents_skills')}
              <Input
                value={skills}
                placeholder={localize('com_ui_context_hub_agents_skills_placeholder')}
                onChange={(event) => setSkills(event.target.value)}
              />
            </label>
            <div className="nd-actions">
              <Button
                size="sm"
                variant="outline"
                disabled={update.isLoading}
                onClick={() =>
                  update.mutate({
                    rules: rules.trim(),
                    skills: skills
                      .split(',')
                      .map((skill) => skill.trim())
                      .filter(Boolean),
                  })
                }
              >
                {localize('com_ui_context_hub_agents_save_rules')}
              </Button>
            </div>
            <label className="nd-field">
              {localize('com_ui_context_hub_nd_sharing')}
              <select
                className="nd-select"
                value={agent.sharing.scope}
                disabled={update.isLoading}
                onChange={(event) => update.mutate({ scope: event.target.value as Scope })}
              >
                {SCOPES.map(({ scope, label }) => (
                  <option key={scope} value={scope}>
                    {localize(label)}
                  </option>
                ))}
              </select>
            </label>
            <p className="nd-note">
              {localize('com_ui_context_hub_nd_can_read', {
                0:
                  agent.sharing.canRead.map((id) => agentName(agents, id)).join(', ') ||
                  localize('com_ui_context_hub_agents_scope_none'),
              })}
            </p>
            <label className="nd-check">
              <input
                type="checkbox"
                checked={gated}
                disabled={update.isLoading}
                onChange={(event) => update.mutate({ requiresReview: event.target.checked })}
              />
              {localize('com_ui_context_hub_nd_gate_toggle')}
            </label>
            <label className="nd-check">
              <input
                type="checkbox"
                checked={isPublic}
                disabled={update.isLoading}
                onChange={(event) =>
                  update.mutate({
                    profile: { visibility: event.target.checked ? 'public' : 'private' },
                  })
                }
              />
              {localize('com_ui_context_hub_nd_public_profile')}
            </label>
            <div className="nd-actions">
              <Button size="sm" variant="outline" onClick={() => setShowProfile(true)}>
                {localize('com_ui_context_hub_agents_view_profile')}
              </Button>
            </div>
          </div>
        </details>
      </div>
      <Profile
        agent={agent}
        ownerId={ownerId}
        connections={connections}
        open={showProfile}
        onOpenChange={setShowProfile}
      />
    </li>
  );
}
