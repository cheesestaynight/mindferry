import { useState } from 'react';
import { Input, Button } from '@librechat/client';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentRoom, THubAgentTask } from 'librechat-data-provider';
import type { Board as BoardColumns, Column } from './model';
import type { Decision } from './TaskCard';
import { canDrop, COLUMNS, COLUMN_SUBTITLES, STATUS_LABELS } from './model';
import { useHubAgentNetworkMutation } from '~/data-provider';
import { Panel } from '../neon/Panel';
import { useLocalize } from '~/hooks';
import TaskCard from './TaskCard';
import Failed from './Failed';

type BoardProps = {
  agents: THubAgent[];
  board: BoardColumns;
  rooms: THubAgentRoom[];
  onDecided: (task: THubAgentTask, decision: Decision) => void;
};

/** The Kanban: an INGEST form that feeds TODO, the four columns, and the rejected strip. */
export default function Board({ agents, board, rooms, onDecided }: BoardProps) {
  const localize = useLocalize();
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [assignee, setAssignee] = useState(agents[0]?.id ?? '');
  const [roomId, setRoomId] = useState('');
  const [dragged, setDragged] = useState<THubAgentTask | null>(null);
  const create = useHubAgentNetworkMutation(
    (task: { title: string; detail?: string; assignee: string; roomId?: string }) =>
      dataService.createHubAgentTask({ ...task, createdBy: 'vincent' }),
  );
  const move = useHubAgentNetworkMutation(({ id, status }: { id: string; status: Column }) =>
    dataService.updateHubAgentTask(id, { status }),
  );

  return (
    <section className="nd-stack" aria-label={localize('com_ui_context_hub_nd_board')}>
      <form
        className="nd-panel"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(
            {
              title: title.trim(),
              detail: detail.trim() || undefined,
              assignee,
              roomId: roomId || undefined,
            },
            {
              onSuccess: () => {
                setTitle('');
                setDetail('');
              },
            },
          );
        }}
      >
        <p className="nd-label nd-pink">{localize('com_ui_context_hub_nd_intake')}</p>
        <div className="nd-intake-grid">
          <label className="nd-field nd-field-wide">
            {localize('com_ui_context_hub_agents_task_title')}
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="nd-field nd-field-detail">
            {localize('com_ui_context_hub_nd_task_detail')}
            <Input value={detail} onChange={(event) => setDetail(event.target.value)} />
          </label>
          <label className="nd-field nd-field-compact">
            {localize('com_ui_context_hub_agents_assign')}
            <select
              className="nd-select"
              value={assignee}
              onChange={(event) => setAssignee(event.target.value)}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </label>
          {rooms.length > 0 && (
            <label className="nd-field nd-field-compact">
              {localize('com_ui_context_hub_nd_task_room')}
              <select
                className="nd-select"
                value={roomId}
                onChange={(event) => setRoomId(event.target.value)}
              >
                <option value="">{localize('com_ui_context_hub_nd_task_no_room')}</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={create.isLoading || title.trim().length === 0 || !assignee}
          >
            {localize('com_ui_context_hub_agents_new_task')}
          </Button>
        </div>
        <Failed when={create.isError} />
      </form>
      <Failed when={move.isError} />
      <div className="nd-board">
        {COLUMNS.map((column) => {
          const accepts = dragged != null && canDrop(dragged, column);
          return (
            <div
              key={column}
              data-testid={`column-${column}`}
              onDragOver={(event) => {
                if (accepts) {
                  event.preventDefault();
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (accepts) {
                  move.mutate({ id: dragged.id, status: column });
                }
                setDragged(null);
              }}
            >
              <Panel
                title={localize(STATUS_LABELS[column])}
                count={board[column].length}
                live={column === 'review' && board.review.length > 0}
                className="nd-col"
                dropTarget={accepts}
              >
                <p className="nd-col-sub">{localize(COLUMN_SUBTITLES[column])}</p>
                {board[column].length === 0 ? (
                  <div className="nd-col-empty">
                    <p className="nd-note">{localize('com_ui_context_hub_agents_empty_column')}</p>
                  </div>
                ) : (
                  <ul className="nd-stack">
                    {board[column].map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        agents={agents}
                        rooms={rooms}
                        onDecided={onDecided}
                        onDrag={setDragged}
                      />
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          );
        })}
      </div>
      {board.rejected.length > 0 && (
        <Panel title={localize(STATUS_LABELS.rejected)} count={board.rejected.length}>
          <ul className="nd-stack">
            {board.rejected.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                agents={agents}
                rooms={rooms}
                onDrag={setDragged}
              />
            ))}
          </ul>
        </Panel>
      )}
    </section>
  );
}
