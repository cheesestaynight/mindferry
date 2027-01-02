import { useRef, useState } from 'react';
import { Button, Spinner } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgentTask } from 'librechat-data-provider';
import type { Decision } from './factory/TaskCard';
import { useHubAgentNetworkMutation, useHubAgentNetworkQuery } from '~/data-provider';
import { STAGE_HINTS, STAGE_LABELS, stageCounts, STAGES } from './factory/model';
import Activity from './factory/Activity';
import AddAgent from './factory/AddAgent';
import Station from './factory/Station';
import Failed from './factory/Failed';
import { useLocalize } from '~/hooks';
import Board from './factory/Board';
import Rooms from './factory/Rooms';
import Header from './neon/Header';
import { cn } from '~/utils';

/**
 * The Agent Network as a software factory, built to docs/second-brain-design.md: the pipeline, a
 * station for every registered agent, the board with its review gate, then rooms and activity.
 */
export default function HubAgents() {
  const localize = useLocalize();
  const query = useHubAgentNetworkQuery();
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [decided, setDecided] = useState<{ task: THubAgentTask; decision: Decision } | null>(null);
  const undo = useHubAgentNetworkMutation((id: string) =>
    dataService.updateHubAgentTask(id, { status: 'review' }),
  );

  if (query.isLoading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <p className="text-text-secondary py-6 text-center text-sm" role="alert">
        {localize('com_ui_context_hub_browse_load_error')}
      </p>
    );
  }

  const { agents, board, connections, ownerId, tasks, rooms } = query.data;
  const stationRooms = rooms ?? [];
  const counts = stageCounts(board);
  const showReview = () =>
    boardRef.current
      ?.querySelector('[data-testid="column-review"]')
      ?.scrollIntoView({ block: 'start' });

  return (
    <div className="nd dark">
      <div className="nd-body">
        <Header
          brand={['AGENT', 'FACTORY']}
          subtitle={localize('com_ui_context_hub_agents_hint')}
          stats={[
            { label: localize('com_ui_context_hub_agents_stat_agents'), value: agents.length },
            { label: localize('com_ui_context_hub_agents_stat_tasks'), value: tasks.length },
            {
              label: localize('com_ui_context_hub_agents_board_review'),
              value: counts.review,
              live: counts.review > 0,
            },
            { label: localize('com_ui_context_hub_agents_board_done'), value: counts.ship },
          ]}
        />
        <ol className="nd-pipeline" aria-label={localize('com_ui_context_hub_agents_pipeline')}>
          {STAGES.map((stage, index) => (
            <li
              key={stage}
              className={cn(
                stage === 'review' && counts.review > 0 && 'nd-live',
                stage === 'build' && counts.build > 0 && 'nd-active',
              )}
            >
              <div className="nd-stage-top">
                <span className="nd-stage-num">{String(index + 1).padStart(2, '0')}</span>
                <h3>{localize(STAGE_LABELS[stage])}</h3>
              </div>
              <strong>{counts[stage]}</strong>
              <span className="nd-meta">{localize(STAGE_HINTS[stage])}</span>
            </li>
          ))}
        </ol>
        {decided != null && (
          <div className="nd-panel" role="status">
            <div className="nd-actions">
              <span>
                {localize(
                  decided.decision === 'approve'
                    ? 'com_ui_context_hub_agents_decision_approved'
                    : 'com_ui_context_hub_agents_decision_rejected',
                  { 0: decided.task.title },
                )}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={undo.isLoading}
                onClick={() => undo.mutate(decided.task.id, { onSuccess: () => setDecided(null) })}
              >
                {localize('com_ui_context_hub_agents_undo')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDecided(null)}>
                {localize('com_ui_context_hub_agents_close')}
              </Button>
            </div>
            <Failed when={undo.isError} />
          </div>
        )}
        {counts.review > 0 && (
          <div className="nd-panel nd-live" role="status">
            <div className="nd-actions">
              <span className="nd-pink">
                {localize('com_ui_context_hub_agents_needs_you', { 0: String(counts.review) })}
              </span>
              <Button size="sm" onClick={showReview}>
                {localize('com_ui_context_hub_nd_go_review')}
              </Button>
            </div>
          </div>
        )}
        <ul className="nd-stations" aria-label={localize('com_ui_context_hub_nd_stations')}>
          {agents.map((agent, position) => (
            <Station
              key={agent.id}
              agent={agent}
              agents={agents}
              rooms={stationRooms}
              tasks={tasks.filter((task) => task.assignee === agent.id)}
              connections={(connections ?? []).filter(({ agentId }) => agentId === agent.id)}
              ownerId={ownerId}
              position={position}
              onReview={showReview}
            />
          ))}
          <AddAgent />
        </ul>
        <div ref={boardRef}>
          <Board
            agents={agents}
            board={board}
            rooms={stationRooms}
            onDecided={(task, decision) => setDecided({ task, decision })}
          />
        </div>
        <Rooms rooms={stationRooms} agents={agents} />
        <Activity tasks={tasks} agents={agents} />
      </div>
    </div>
  );
}
