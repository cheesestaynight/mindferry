import type { THubNote } from 'librechat-data-provider';
import { sourceLabel } from '../surface';

/** One line of `text`, cut at `max` characters. */
export const trim = (text: string, max: number): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

export const formatDay = (iso: string): string =>
  new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });

export const formatStamp = (iso: string): string =>
  new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** What a note is filed under: its category, or where it came from. */
export const noteTopic = (note: THubNote): string =>
  note.category ?? sourceLabel(note.source ?? 'mindferry');
