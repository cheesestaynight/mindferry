import { autoCategory, isVisibleNote } from './secondBrain';

/** NotebookLM-like notebooks derived from hub note categories: no new store,
 *  a notebook is a topic view over approved notes/docs. Proposed agent notes
 *  (Hermes/OpenClaw results) stay in the review queue until approved. */
export interface NotebookNote {
  id: string; title: string; text: string; category?: string; source?: string;
  status?: 'proposed' | 'approved' | 'rejected'; createdAt: Date | string;
}
export interface Citation { noteId: string; title: string; excerpt: string }
export interface Notebook {
  topic: string; noteCount: number; sources: string[]; updatedAt?: string;
  noteIds: string[];
}
export const topicOf: (n: NotebookNote) => string = (n) =>
  n.category?.trim() || autoCategory(n.title, n.text) || 'Uncategorized';

export function groupNotebooks(notes: NotebookNote[]): Notebook[] {
  const by = new Map<string, NotebookNote[]>();
  for (const n of notes.filter((x) => isVisibleNote(x) && x.source !== 'agent-network')) {
    const t = topicOf(n); by.set(t, [...(by.get(t) ?? []), n]);
  }
  return [...by.entries()].map(([topic, rows]) => ({
    topic, noteCount: rows.length,
    sources: [...new Set(rows.map((r) => r.source ?? 'unknown'))].sort(),
    updatedAt: rows.map((r) => new Date(r.createdAt).toISOString()).sort().at(-1),
    noteIds: rows.map((r) => r.id),
  })).sort((a, b) => b.noteCount - a.noteCount || a.topic.localeCompare(b.topic));
}
export const notesInNotebook: (notes: NotebookNote[], topic: string) => NotebookNote[] = (notes, topic) =>
  notes.filter((n) => isVisibleNote(n) && n.source !== 'agent-network' && topicOf(n) === topic);

const STOP = new Set('the and for with that this from are was were has have had not but you your our their its into about over under than then them they will would can could should khi cho cua trong mot cac nay voi nhu duoc khong tren duoi sau truoc'.split(' '));
const terms = (s: string): string[] =>
  (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !STOP.has(w));
const sentences = (n: NotebookNote): string[] =>
  n.text.replace(/[#>*`\-]+/g, ' ').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim())
    .filter((s) => s.length >= 30 && s.length <= 400 && !/https?:|www\.|[A-Za-z]:\\|\/(opt|home|Users)\/|\b\d{1,3}(\.\d{1,3}){3}\b|@/.test(s));

function rankedSentences(notes: NotebookNote[], query?: string) {
  const freq = new Map<string, number>();
  for (const n of notes) for (const w of terms(`${n.title} ${n.text.slice(0, 4000)}`)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const q = query ? new Set(terms(query)) : undefined;
  const rows: Array<{ note: NotebookNote; sentence: string; score: number }> = [];
  for (const note of notes) for (const sentence of sentences(note).slice(0, 40)) {
    const ws = terms(sentence); if (!ws.length) continue;
    let score = ws.reduce((a, w) => a + Math.log1p(freq.get(w) ?? 0), 0) / Math.sqrt(ws.length);
    if (q) { const hits = ws.filter((w) => q.has(w)).length; if (!hits) continue; score = hits * 10 + score; }
    rows.push({ note, sentence, score });
  }
  const seen = new Set<string>(); const out: typeof rows = [];
  for (const r of rows.sort((a, b) => b.score - a.score)) {
    const key = r.sentence.slice(0, 80).toLowerCase(); if (seen.has(key)) continue;
    seen.add(key); out.push(r);
  }
  return out;
}
const cite = (r: { note: NotebookNote; sentence: string }): Citation =>
  ({ noteId: r.note.id, title: r.note.title, excerpt: r.sentence.slice(0, 280) });

/** Extractive auto summary: top sentences, each carrying its citation. */
export interface NotebookSummary { summary: string; keyPoints: Array<{ text: string; citation: number; source: Citation }>; citations: Citation[] }
export function notebookSummary(notes: NotebookNote[], max = 6): NotebookSummary {
  const points = rankedSentences(notes).slice(0, max)
    .map((r, i) => ({ text: r.sentence, citation: i + 1, source: cite(r) }));
  return {
    summary: points.map((p) => `${p.text} [${p.citation}]`).join(' '),
    keyPoints: points, citations: points.map((p) => p.source),
  };
}
/** Scoped Q&A: answers only from this notebook's notes, with citations.
 *  No match returns an honest empty answer instead of inventing. */
export function notebookAsk(notes: NotebookNote[], question: string): { answer: string; citations: Citation[]; grounded: boolean } {
  const rows = rankedSentences(notes, question).slice(0, 5);
  if (!rows.length) return { answer: '', citations: [] as Citation[], grounded: false };
  return {
    answer: rows.map((r, i) => `${r.sentence} [${i + 1}]`).join(' '),
    citations: rows.map(cite), grounded: true,
  };
}
export interface MindMapNode { label: string; children?: MindMapNode[] }
/** Mind map: topic -> source branches -> note titles (capped). */
export function notebookMindMap(topic: string, notes: NotebookNote[]): MindMapNode {
  const bySource = new Map<string, NotebookNote[]>();
  for (const n of notes) { const s = n.source ?? 'unknown'; bySource.set(s, [...(bySource.get(s) ?? []), n]); }
  return {
    label: topic,
    children: [...bySource.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8)
      .map(([source, rows]) => ({
        label: `${source} (${rows.length})`,
        children: rows.slice(0, 8).map((n) => ({ label: n.title.slice(0, 80) })),
      })),
  };
}
/** Two-host audio overview script; client plays it with built-in TTS ($0). */
export function audioOverviewScript(topic: string, notes: NotebookNote[]): { lines: Array<{ speaker: string; text: string }>; estimatedSeconds: number } {
  const { keyPoints } = notebookSummary(notes, 5);
  const lines = [
    { speaker: 'Host A', text: `Welcome to your ${topic} notebook, built from ${notes.length} sources in MindFerry.` },
    ...keyPoints.flatMap((p, i) => [
      { speaker: i % 2 ? 'Host A' : 'Host B', text: p.text },
      { speaker: i % 2 ? 'Host B' : 'Host A', text: `That comes from "${p.source.title}".` },
    ]),
    { speaker: 'Host B', text: 'That is the overview. Open the notebook to ask questions with citations.' },
  ];
  return { lines, estimatedSeconds: Math.round(lines.reduce((a, l) => a + l.text.split(/\s+/).length, 0) / 2.5) };
}
export interface NotebookDetail extends NotebookSummary { topic: string; noteCount: number; sources: Array<{ id: string; title: string; source: string; createdAt: Date | string }>; mindMap: MindMapNode; audio: { lines: Array<{ speaker: string; text: string }>; estimatedSeconds: number } }
export function notebookDetail(topic: string, notes: NotebookNote[]): NotebookDetail {
  const rows = notesInNotebook(notes, topic);
  return {
    topic, noteCount: rows.length,
    sources: rows.map((n) => ({ id: n.id, title: n.title, source: n.source ?? 'unknown', createdAt: n.createdAt })),
    ...notebookSummary(rows), mindMap: notebookMindMap(topic, rows),
    audio: audioOverviewScript(topic, rows),
  };
}
