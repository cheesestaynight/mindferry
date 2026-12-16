import type { THubSurface } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

export const HUB_SURFACES: readonly THubSurface[] = ['chat', 'code', 'agent', 'other'];

export const SURFACE_LABEL_KEYS: Record<THubSurface, TranslationKeys> = {
  chat: 'com_ui_context_hub_surface_chat',
  code: 'com_ui_context_hub_surface_code',
  agent: 'com_ui_context_hub_surface_agent',
  other: 'com_ui_context_hub_surface_other',
};

/** A thread archived before surfaces were recorded, or imported from an export, is a chat. */
export const surfaceOf = (surface?: THubSurface): THubSurface => surface ?? 'chat';

export const matchesSurface = (surface: THubSurface | undefined, filter?: THubSurface): boolean =>
  filter === undefined || surfaceOf(surface) === filter;

/** Display names for known archive sources; an unknown source shows as recorded. */
const SOURCE_LABELS: Record<string, string> = {
  muse: 'Muse',
  'claude-ai': 'Claude.ai',
  'claude-code': 'Claude Code',
  'agent-ops': 'Agent ops',
  mindferry: 'MindFerry',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  other: 'Other',
};

export const sourceLabel = (source: string): string => SOURCE_LABELS[source] ?? source;

/** `source · category` for a row, either part omitted when absent. */
export const taxonomyLabel = (source?: string, category?: string): string =>
  [source ? sourceLabel(source) : undefined, category].filter(Boolean).join(' · ');
