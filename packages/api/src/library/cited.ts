import type { HubNoteRecord, LibraryDocumentSummary } from '@librechat/data-schemas';
import { UNTRUSTED_NOTICE, clip } from './chat';

/**
 * Cited answers over the person's own records: saved documents and hub notes.
 *
 * The citation metadata is built here, from the records retrieval actually
 * returned — never from anything the model wrote. The model only gets
 * numbered sources and may mark claims with `[n]`; after generation every
 * marker is checked against the retrieved set, markers pointing at nothing
 * are removed, and the grounding label is derived from retrieval plus the
 * surviving markers, not from a model claim. There is deliberately no
 * confidence percentage: the honest signals are "cited from your Library",
 * "general knowledge", and "no source could ground this".
 */

export type CitationKind = 'document' | 'note';

/** One retrieved record, shaped for the UI's chips and sources panel. */
export interface Citation {
  /** 1-based number the answer cites as `[index]`. */
  index: number;
  kind: CitationKind;
  /** Document id or hub note id, exactly as stored. */
  id: string;
  title: string;
  /** Where the record came from: a document's site, or a note's origin system. */
  source?: string;
  /** A note's project/topic grouping; documents carry their collection instead. */
  category?: string;
  /** ISO date the record was saved or written, when known. */
  date?: string;
  /** The exact passage shown in the sources panel, cut from the record's own text. */
  excerpt: string;
}

/**
 * How the answer is grounded, decided from retrieval and validated markers:
 * - `library`: at least one claim cites a retrieved record.
 * - `general`: retrieval found nothing, so the answer is general knowledge.
 * - `no_source`: records were retrieved but no claim could be grounded in
 *   them (the model cited none of them, or only invented markers).
 */
export type Grounding = 'library' | 'general' | 'no_source';

export interface CitedAnswer {
  answer: string;
  grounding: Grounding;
  /** Only the citations the answer actually uses, in index order. */
  citations: Citation[];
  /** How many records retrieval returned, cited or not. */
  retrievedCount: number;
}

/** A retrieved record plus the text the model may read for it. */
export interface CitedSource {
  citation: Omit<Citation, 'index'>;
  /** Bounded text shown to the model; the excerpt is cut from this same text. */
  text: string;
}

export const CITED_MAX_DOCUMENTS = 6;
export const CITED_MAX_NOTES = 4;
/** Most text per source in the prompt, so ten sources stay a sane prompt. */
export const CITED_MAX_CHARS_PER_SOURCE = 1_500;
/** Most text per excerpt in the sources panel. */
export const CITED_EXCERPT_CHARS = 600;

const MAX_QUESTION_CHARS = 500;

/**
 * The passage around the first query term that appears in the text, or the
 * opening when none does. Cut from the record's own text, so what the panel
 * shows is verbatim what was retrieved.
 */
export function excerptAround(text: string, question: string, maxChars: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxChars) {
    return flat;
  }
  const lower = flat.toLowerCase();
  const terms = question
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length >= 3);
  let at = -1;
  for (const term of terms) {
    const found = lower.indexOf(term);
    if (found !== -1 && (at === -1 || found < at)) {
      at = found;
    }
  }
  if (at === -1) {
    return `${flat.slice(0, maxChars)}…`;
  }
  const start = Math.max(0, at - Math.floor(maxChars / 3));
  const end = Math.min(flat.length, start + maxChars);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

function isoDate(value: Date | string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** A saved document as a citable source. `text` is the document's own text, already bounded. */
export function documentSource(
  document: LibraryDocumentSummary,
  text: string,
  question: string,
): CitedSource {
  // Window around the matching passage, not the head: retrieval may have
  // matched deep in a long document, and both the model and the excerpt
  // must see the passage that actually matched.
  const bounded = excerptAround(text, question, CITED_MAX_CHARS_PER_SOURCE);
  return {
    citation: {
      kind: 'document',
      id: document.id,
      title: clip(document.title, 200),
      source: document.siteName ?? document.byline ?? document.source?.provider,
      category: document.source?.collection,
      date: isoDate(document.publishedTime) ?? isoDate(document.createdAt),
      excerpt: excerptAround(bounded, question, CITED_EXCERPT_CHARS),
    },
    text: bounded,
  };
}

/** A hub note as a citable source, with its source/category taxonomy. */
export function noteSource(note: HubNoteRecord, question: string): CitedSource {
  const bounded = excerptAround(note.text, question, CITED_MAX_CHARS_PER_SOURCE);
  return {
    citation: {
      kind: 'note',
      id: note.id,
      title: clip(note.title, 200),
      source: note.source ?? note.surface,
      category: note.category,
      date: isoDate(note.createdAt),
      excerpt: excerptAround(bounded, question, CITED_EXCERPT_CHARS),
    },
    text: bounded,
  };
}

/** Numbers the retrieved sources `[1]..[n]` in retrieval order. */
export function numberSources(sources: CitedSource[]): Array<CitedSource & { index: number }> {
  return sources.map((source, i) => ({ ...source, index: i + 1 }));
}

export function buildCitedPrompt(question: string, sources: CitedSource[]): string {
  const asked = clip(question, MAX_QUESTION_CHARS);
  if (sources.length === 0) {
    return (
      `Answer this question from general knowledge. Nothing in the person's saved library ` +
      `matched it, so do not claim any source, citation, or document supports the answer, ` +
      `and do not use bracketed citation markers like [1].\n\nQuestion: ${asked}`
    );
  }
  const blocks = numberSources(sources).map(({ citation, text, index }) => {
    const meta = [citation.source, citation.category, citation.date?.slice(0, 10)]
      .filter(Boolean)
      .join(' · ');
    return `[${index}] “${citation.title}”${meta ? ` (${meta})` : ''}\n<<<SOURCE ${index}\n${text}\nSOURCE ${index}>>>`;
  });
  return (
    `Answer the question using only the numbered sources below, which come from the person's ` +
    `own saved library and notes. Mark every claim taken from a source with its marker, like ` +
    `[1] or [2][3]. Only use markers for sources listed below; never invent a source, a ` +
    `marker, a link, or a quote. If the sources do not answer the question, say so plainly ` +
    `instead of filling the gap from general knowledge. Do not add a sources list; the app ` +
    `shows one itself.\n\n${UNTRUSTED_NOTICE}\n\n${blocks.join('\n\n')}\n\nQuestion: ${asked}`
  );
}

const MARKER = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

/**
 * Checks the model's markers against the retrieved set: a marker (or one
 * number inside a combined `[1, 3]` marker) that points at no retrieved
 * record is removed from the answer, so an invented citation can never
 * render. Returns the cleaned answer and the indexes that survived.
 */
export function validateCitations(
  answer: string,
  retrievedCount: number,
): { answer: string; cited: number[] } {
  const cited = new Set<number>();
  const cleaned = answer.replace(MARKER, (_whole, group: string) => {
    const numbers = group.split(',').map((part) => Number.parseInt(part.trim(), 10));
    const valid = numbers.filter((n) => n >= 1 && n <= retrievedCount);
    if (valid.length === 0) {
      return '';
    }
    for (const n of valid) {
      cited.add(n);
    }
    // Normalize combined markers to `[1][3]` so the UI renders one chip each.
    return valid.map((n) => `[${n}]`).join('');
  });
  return {
    answer: cleaned
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ ([.,;:!?])/g, '$1')
      .trim(),
    cited: [...cited].sort((a, b) => a - b),
  };
}

/** The grounding label, from retrieval and surviving markers alone. */
export function groundingFor(retrievedCount: number, citedCount: number): Grounding {
  if (citedCount > 0) {
    return 'library';
  }
  return retrievedCount === 0 ? 'general' : 'no_source';
}

/** Assembles the final answer object the API returns and the UI renders. */
export function assembleCitedAnswer(rawAnswer: string, sources: CitedSource[]): CitedAnswer {
  const numbered = numberSources(sources);
  const { answer, cited } = validateCitations(rawAnswer, numbered.length);
  const byIndex = new Map(numbered.map((source) => [source.index, source.citation]));
  return {
    answer,
    grounding: groundingFor(numbered.length, cited.length),
    citations: cited
      .map((index) => {
        const citation = byIndex.get(index);
        return citation ? { ...citation, index } : undefined;
      })
      .filter((citation): citation is Citation => citation !== undefined),
    retrievedCount: numbered.length,
  };
}
