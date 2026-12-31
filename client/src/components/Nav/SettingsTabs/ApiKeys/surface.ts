import type { THubSurface } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

export const HUB_SURFACES: readonly THubSurface[] = ['chat', 'code', 'agent', 'other'];

export const SURFACE_LABEL_KEYS: Record<THubSurface, TranslationKeys> = {
  chat: 'com_ui_context_hub_surface_chat',
  code: 'com_ui_context_hub_surface_code',
  agent: 'com_ui_context_hub_surface_agent',
  other: 'com_ui_context_hub_surface_other',
};

/**
 * Notes archived before surfaces were recorded carry only their origin
 * `source`, so derive the surface from it: Claude Code notes are Code,
 * agent-ops notes are Agent, MOC/imported notes are Other, and the chat
 * clients (Muse, Claude.ai, ChatGPT, Gemini, MindFerry) are Chat. A row
 * with neither surface nor source is a legacy chat.
 */
const SOURCE_SURFACES: Record<string, THubSurface> = {
  'claude-code': 'code',
  codex: 'code',
  cursor: 'code',
  vscode: 'code',
  'agent-ops': 'agent',
  'agent-network': 'agent',
  hermes: 'agent',
  openclaw: 'agent',
  muse: 'chat',
  'claude-ai': 'chat',
  chatgpt: 'chat',
  gemini: 'chat',
  mindferry: 'chat',
  moc: 'other',
  notion: 'other',
  other: 'other',
};

export const surfaceOf = (surface?: THubSurface, source?: string): THubSurface =>
  surface ?? (source ? (SOURCE_SURFACES[source] ?? 'other') : 'chat');

export const matchesSurface = (
  surface: THubSurface | undefined,
  filter?: THubSurface,
  source?: string,
): boolean => filter === undefined || surfaceOf(surface, source) === filter;

/** Display names for known archive sources; an unknown source shows as recorded. */
const SOURCE_LABELS: Record<string, string> = {
  muse: 'Muse',
  'claude-ai': 'Claude.ai',
  'claude-code': 'Claude Code',
  'agent-ops': 'Agent ops',
  mindferry: 'MindFerry',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  moc: 'moc',
  other: 'Other',
};

export const sourceLabel = (source: string): string => SOURCE_LABELS[source] ?? source;

/** `source · category` for a row, either part omitted when absent. */
export const taxonomyLabel = (source?: string, category?: string): string =>
  [source ? sourceLabel(source) : undefined, category].filter(Boolean).join(' · ');
