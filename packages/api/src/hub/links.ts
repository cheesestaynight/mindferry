/**
 * Wikilink / backlink layer (Obsidian model).
 *
 * Hub notes already carry Obsidian-style `[[Title]]` and `[[Title|alias]]`
 * links in their markdown (vault export, chat-sync summaries, map notes),
 * but nothing parsed them: search results and note reads showed raw text
 * with no outgoing links, no backlinks, and no way to regenerate a map
 * note from the link graph. This module is the pure, dependency-free core
 * for that: extract links, build the backlink index over a note set, and
 * render a deterministic map/index note. Callers (browse route, MCP
 * get_note, vault export) can attach `links`/`backlinks` without a schema
 * change because everything is derived from note text at read time.
 */

export interface LinkableNote {
  id: string;
  title: string;
  body?: string;
  category?: string;
  source?: string;
}

export interface NoteLinks {
  /** Outgoing wikilink targets, de-duplicated, first-seen order. */
  outgoing: string[];
  /** Titles of notes that link to this note, sorted. */
  backlinks: string[];
  /** Outgoing targets with no matching note title (Obsidian "unresolved"). */
  unresolved: string[];
}

// Hub titles start with a bracketed category, e.g. `[[[Boetha] title]]`, so a
// single `]` inside the target (not followed by another `]`) is part of the
// title, not the closing delimiter.
const WIKILINK = /\[\[((?:[^\]|#]|\](?!\]))+)(?:#[^\]|]*)?(?:\|(?:[^\]]|\](?!\]))*)?\]\]/g;

/** Extract wikilink targets from markdown, ignoring fenced code blocks. */
export function extractWikilinks(markdown: string | undefined): string[] {
  if (!markdown) {
    return [];
  }
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, '');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const match of withoutCode.matchAll(WIKILINK)) {
    const target = match[1].trim();
    const key = target.toLowerCase();
    if (target && !seen.has(key)) {
      seen.add(key);
      out.push(target);
    }
  }
  return out;
}

/** Build outgoing/backlink/unresolved links for every note in the set. */
export function buildLinkIndex(notes: LinkableNote[]): Map<string, NoteLinks> {
  const byTitle = new Map<string, LinkableNote>();
  for (const note of notes) {
    byTitle.set(note.title.trim().toLowerCase(), note);
  }
  const index = new Map<string, NoteLinks>();
  for (const note of notes) {
    index.set(note.id, {
      outgoing: extractWikilinks(note.body),
      backlinks: [],
      unresolved: [],
    });
  }
  for (const note of notes) {
    const links = index.get(note.id);
    if (!links) {
      continue;
    }
    for (const target of links.outgoing) {
      const hit = byTitle.get(target.toLowerCase());
      if (!hit) {
        links.unresolved.push(target);
      } else if (hit.id !== note.id) {
        index.get(hit.id)?.backlinks.push(note.title);
      }
    }
  }
  for (const links of index.values()) {
    links.backlinks.sort((a, b) => a.localeCompare(b));
  }
  return index;
}

/**
 * Render a deterministic map/index note (Obsidian MOC) grouped by
 * category, then source, with wikilinks so the map itself joins the graph.
 * Regenerating from the same note set yields byte-identical output, so a
 * scheduled job can overwrite the map note safely and diffs stay clean.
 */
export function renderMapNote(notes: LinkableNote[], title = 'Map'): string {
  const index = buildLinkIndex(notes);
  const groups = new Map<string, LinkableNote[]>();
  for (const note of notes) {
    const key = note.category?.trim() || note.source?.trim() || 'Uncategorized';
    const list = groups.get(key) ?? [];
    list.push(note);
    groups.set(key, list);
  }
  const lines: string[] = [`# ${title}`, '', `${notes.length} notes.`, ''];
  for (const key of [...groups.keys()].sort((a, b) => a.localeCompare(b))) {
    lines.push(`## ${key}`, '');
    const sorted = [...(groups.get(key) ?? [])].sort((a, b) => a.title.localeCompare(b.title));
    for (const note of sorted) {
      const backlinks = index.get(note.id)?.backlinks.length ?? 0;
      lines.push(`- [[${note.title}]]${backlinks ? ` (${backlinks} backlinks)` : ''}`);
    }
    lines.push('');
  }
  const unresolved = new Set<string>();
  for (const links of index.values()) {
    for (const target of links.unresolved) {
      unresolved.add(target);
    }
  }
  if (unresolved.size) {
    lines.push('## Unresolved links', '');
    for (const target of [...unresolved].sort((a, b) => a.localeCompare(b))) {
      lines.push(`- [[${target}]]`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
