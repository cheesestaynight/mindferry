import type { THubAgent, THubAgentTask } from 'librechat-data-provider';
import { formatStamp } from '../neon/format';
import { Panel } from '../neon/Panel';
import { useLocalize } from '~/hooks';
import { agentName } from './model';

const SHOWN = 12;

type ActivityProps = { tasks: THubAgentTask[]; agents: THubAgent[] };

/** What happened lately, read from the dates every task already carries. */
export default function Activity({ tasks, agents }: ActivityProps) {
  const localize = useLocalize();
  const nameOf = (id: string) => agentName(agents, id);
  const events = tasks
    .flatMap((task) => [
      {
        at: task.createdAt,
        text: localize('com_ui_context_hub_agents_activity_created', {
          0: nameOf(task.createdBy),
          1: task.title,
          2: nameOf(task.assignee),
        }),
      },
      ...task.handoffs.map((handoff) => ({
        at: handoff.at,
        text: localize('com_ui_context_hub_agents_activity_handoff', {
          0: nameOf(handoff.from),
          1: task.title,
          2: nameOf(handoff.to),
        }),
      })),
      ...task.evidence.map((evidence) => ({
        at: evidence.at,
        text: localize('com_ui_context_hub_agents_activity_evidence', {
          0: nameOf(evidence.by),
          1: task.title,
          2: evidence.detail,
        }),
      })),
      ...(task.dispatch
        ? [
            {
              at: task.dispatch.completedAt ?? task.dispatch.sentAt ?? task.dispatch.queuedAt,
              text: localize('com_ui_context_hub_agents_activity_dispatch', {
                0: task.dispatch.status,
                1: task.title,
              }),
            },
          ]
        : []),
      ...(task.review
        ? [
            {
              at: task.review.at,
              text: localize('com_ui_context_hub_agents_activity_review', {
                0: localize(
                  task.review.decision === 'approve'
                    ? 'com_ui_context_hub_agents_activity_approved'
                    : 'com_ui_context_hub_agents_activity_rejected',
                ),
                1: task.title,
              }),
            },
          ]
        : []),
    ])
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, SHOWN);

  return (
    <Panel title={localize('com_ui_context_hub_agents_activity')}>
      {events.length === 0 ? (
        <p className="nd-note">{localize('com_ui_context_hub_agents_activity_empty')}</p>
      ) : (
        <ul className="nd-stack">
          {events.map((event, index) => (
            <li key={`${event.at}-${index}`}>
              <span className="nd-meta">{formatStamp(event.at)}</span>
              <span>{event.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
