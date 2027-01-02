import type { THubAgent, THubAgentTask, THubAgentTaskStatus } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

/** Kanban columns in order. Rejected tasks have their own strip under the board. */
export const COLUMNS = ['todo', 'in_progress', 'review', 'done'] as const;
export type Column = (typeof COLUMNS)[number];

export const STATUS_LABELS: Record<THubAgentTaskStatus, TranslationKeys> = {
  todo: 'com_ui_context_hub_agents_board_todo',
  in_progress: 'com_ui_context_hub_agents_board_in_progress',
  review: 'com_ui_context_hub_agents_board_review',
  done: 'com_ui_context_hub_agents_board_done',
  rejected: 'com_ui_context_hub_agents_board_rejected',
};

export const COLUMN_SUBTITLES: Record<Column, TranslationKeys> = {
  todo: 'com_ui_context_hub_nd_col_todo_sub',
  in_progress: 'com_ui_context_hub_nd_col_in_progress_sub',
  review: 'com_ui_context_hub_nd_col_review_sub',
  done: 'com_ui_context_hub_nd_col_done_sub',
};

export const MOVE_LABELS: Record<'back' | 'next', TranslationKeys> = {
  back: 'com_ui_context_hub_agents_move_back',
  next: 'com_ui_context_hub_agents_move_next',
};

export const NEXT: Partial<Record<THubAgentTaskStatus, Column>> = {
  todo: 'in_progress',
  in_progress: 'review',
  rejected: 'todo',
};
export const PREVIOUS: Partial<Record<THubAgentTaskStatus, Column>> = {
  in_progress: 'todo',
  done: 'review',
};

export type Board = Record<THubAgentTaskStatus, THubAgentTask[]>;

export const STAGES = ['ingest', 'triage', 'build', 'review', 'ship'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, TranslationKeys> = {
  ingest: 'com_ui_context_hub_nd_stage_ingest',
  triage: 'com_ui_context_hub_nd_stage_triage',
  build: 'com_ui_context_hub_nd_stage_build',
  review: 'com_ui_context_hub_nd_stage_review',
  ship: 'com_ui_context_hub_nd_stage_ship',
};

export const STAGE_HINTS: Record<Stage, TranslationKeys> = {
  ingest: 'com_ui_context_hub_nd_stage_ingest_hint',
  triage: 'com_ui_context_hub_nd_stage_triage_hint',
  build: 'com_ui_context_hub_nd_stage_build_hint',
  review: 'com_ui_context_hub_nd_stage_review_hint',
  ship: 'com_ui_context_hub_nd_stage_ship_hint',
};

/** How many tasks each factory stage holds. Ingest counts everything the factory was given. */
export function stageCounts(board: Board): Record<Stage, number> {
  const counts = {
    triage: board.todo.length,
    build: board.in_progress.length,
    review: board.review.length,
    ship: board.done.length,
  };
  return {
    ingest: counts.triage + counts.build + counts.review + counts.ship + board.rejected.length,
    ...counts,
  };
}

/** The review gate: a task leaves review, and enters done, only through a decision. */
export const canDrop = (task: THubAgentTask, column: Column): boolean =>
  task.status !== 'review' && task.status !== column && column !== 'done';

/** The person signs their own tasks and messages as `vincent`, which is no agent's id. */
export const agentName = (agents: THubAgent[], id: string): string =>
  id === 'vincent' ? 'Vincent' : (agents.find((agent) => agent.id === id)?.name ?? id);

export const agentLabel = (agents: THubAgent[], id: string): string => {
  const provider = agents.find((agent) => agent.id === id)?.provider;
  return provider ? `${agentName(agents, id)} / ${provider}` : agentName(agents, id);
};

export const agentId = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
