import type { Response } from 'express';
import type { ServerRequest } from '../types/http';

/**
 * Boetha component registry: the named, reusable UI pieces behind MindFerry's
 * Agent Network, described once so agents (via MCP list_components /
 * get_component) and the app (via GET /api/hub/components) build with the same
 * vocabulary instead of inventing look-alikes. Identity rule: indigo ink on
 * warm paper, serif voice, spring motion that explains state. No gradients
 * for decoration, no glass, no glow.
 */

export interface BoethaComponent {
  id: string;
  name: string;
  category: 'agent' | 'board' | 'review' | 'notebook' | 'motion';
  description: string;
  cssClasses: string[];
  props: string[];
  usage: string;
}

export const BOETHA_COMPONENTS: BoethaComponent[] = [
  {
    id: 'agent-orb',
    name: 'Agent Orb',
    category: 'agent',
    description:
      'Breathing signature orb for one agent: ink-tinted sphere with the initial, slow 3.6s breath, status dot. The one playful element on a quiet card.',
    cssClasses: ['mf-agent-orb', 'mf-status-dot'],
    props: ['name', 'color', 'status'],
    usage: 'Agent cards and profile modal header. Pause the breath when the agent is paused or offline.',
  },
  {
    id: 'agent-card',
    name: 'Agent Card',
    category: 'agent',
    description:
      'Identity card: serif name, mono id and status, now-doing line, Pause and Review controls always visible, sharing rules in plain words.',
    cssClasses: ['mf-agent-card', 'mf-agent-name', 'mf-mono'],
    props: ['agent', 'tasks', 'connections'],
    usage: 'One per agent in the network grid. Spring hover lift, hairline border, agent color left rule.',
  },
  {
    id: 'task-card',
    name: 'Task Card',
    category: 'board',
    description:
      'Quiet board card: title, mono assignee and stamp, evidence and handoffs inline, dispatch chip when sent.',
    cssClasses: ['mf-task-card', 'mf-mono'],
    props: ['task', 'agents'],
    usage: 'Inside the five board columns. Agent-created cards keep the indigo left rule.',
  },
  {
    id: 'swipe-review-card',
    name: 'Swipe Review Card',
    category: 'review',
    description:
      'Review-queue card you drag: right approves, left rejects, tilt follows the drag, release past the threshold flies out with spring overshoot, short drag springs back. Buttons stay for keyboard and mouse precision, and every decision offers Undo.',
    cssClasses: ['mf-swipe-card', 'mf-swipe-label'],
    props: ['task', 'onReview'],
    usage: 'Only in the Waiting for you column. Never swipe-delete; a decision is reversible via Undo.',
  },
  {
    id: 'needs-you-banner',
    name: 'Needs You Banner',
    category: 'review',
    description:
      'One-line queue banner naming how many results wait for the owner, indigo tint, no alarm color.',
    cssClasses: ['mf-needs-you', 'mf-board-col-needs-you'],
    props: ['count'],
    usage: 'Above the agent grid whenever the review queue is non-empty.',
  },
  {
    id: 'activity-trail',
    name: 'Activity Trail',
    category: 'board',
    description:
      'Newest-first hairline rows of created, handoff, evidence, dispatch and review events with mono stamps. Failure and retry stay visible, never buried in a log.',
    cssClasses: ['mf-activity', 'mf-mono'],
    props: ['events'],
    usage: 'Below the board, top twelve events.',
  },
  {
    id: 'notebook-columns',
    name: 'Notebook Columns',
    category: 'notebook',
    description:
      'Sources, Chat and Studio three-column notebook: pastel source cards, pill ask bar, mind map and two-host audio in Studio.',
    cssClasses: ['mf-rise'],
    props: ['notebook', 'sources'],
    usage: 'Notebooks tab. Stacks vertically on narrow screens.',
  },
  {
    id: 'spring-motion',
    name: 'Spring Motion',
    category: 'motion',
    description:
      'Shared spring physics tokens: overshoot cubic-bezier for entrances and releases, softer spring for hovers, 150 to 460ms. Motion explains a state change or it is removed. Reduced motion turns it all off.',
    cssClasses: ['mf-rise', 'mf-stagger', 'mf-chip', 'mf-tab'],
    props: [],
    usage: 'Use var(--mf-spring) and var(--mf-spring-soft) from the agents paper scope; never ease for a release.',
  },
];

export function listBoethaComponents(category?: string): BoethaComponent[] {
  if (!category) {
    return BOETHA_COMPONENTS;
  }
  return BOETHA_COMPONENTS.filter((c) => c.category === category);
}

export function getBoethaComponent(id: string): BoethaComponent | null {
  return BOETHA_COMPONENTS.find((c) => c.id === id) ?? null;
}

export function renderComponentList(category?: string): string {
  const rows = listBoethaComponents(category);
  if (rows.length === 0) {
    return `No Boetha component in category "${category}". Categories: agent, board, review, notebook, motion.`;
  }
  return rows
    .map((c) => `- ${c.id} (${c.category}): ${c.name}. ${c.description}`)
    .join('\n');
}

export function renderComponent(id: string): string {
  const c = getBoethaComponent(id);
  if (!c) {
    return `No Boetha component "${id}". Call list_components for the registry.`;
  }
  return [
    `## ${c.name} (${c.id}, ${c.category})`,
    c.description,
    `CSS: ${c.cssClasses.join(', ') || 'none'}`,
    `Props: ${c.props.join(', ') || 'none'}`,
    `Usage: ${c.usage}`,
  ].join('\n');
}

/** GET /api/hub/components and /api/hub/components/:id (JWT, read-only). */
export function createHubComponentsHandler(): (req: ServerRequest, res: Response) => Promise<void> {
  return async (req, res) => {
    const id = typeof req.params?.id === 'string' ? req.params.id : undefined;
    if (id) {
      const component = getBoethaComponent(id);
      if (!component) {
        res.status(404).json({
          error: { message: 'Unknown component', type: 'invalid_request_error', code: 'not_found' },
        });
        return;
      }
      res.status(200).json({ component });
      return;
    }
    const category =
      typeof req.query?.category === 'string' ? req.query.category : undefined;
    res.status(200).json({ components: listBoethaComponents(category) });
  };
}
