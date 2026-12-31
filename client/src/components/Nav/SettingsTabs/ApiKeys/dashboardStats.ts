import type { THubNote, THubSyncSource } from 'librechat-data-provider';

export type DashboardHub = { note: THubNote; degree: number; contested: boolean; isNew: boolean };

/** Proposals shown among the cards. The rest are counted in graph health, not hidden. */
const MAX_CONTESTED_HUBS = 2;

/** Pure rollup for the Second brain dashboard, from real hub data only. */
export type DashboardStats = {
  wiki: number;
  raw: number;
  proposed: number;
  links: number;
  unresolved: number;
  orphans: number;
  stale: number;
  contested: number;
  lintIssues: number;
  health: number;
  sources: Array<{
    name: string;
    notes: number;
    threads: number;
    proposed: number;
    health: string;
  }>;
  topCited: Array<{ title: string; cites: number }>;
  topCiting: Array<{ title: string; cites: number }>;
  contestedTitles: string[];
  orphanTitles: string[];
  brokenTitles: string[];
  /** Notes worth a card: proposals waiting for a decision first, then the most linked. */
  hubs: DashboardHub[];
};

export function dashboardStats(
  allNotes: THubNote[],
  syncSources: THubSyncSource[],
  threadCount: number,
  now: number = Date.now(),
): DashboardStats {
  const notes = allNotes.filter((n) => n.source !== 'agent-network');
  const wikiNotes = notes.filter((n) => (n.status ?? 'approved') === 'approved');
  const proposedNotes = notes.filter((n) => n.status === 'proposed');
  const out = (n: THubNote) => n.links?.outgoing.length ?? 0;
  const back = (n: THubNote) => n.links?.backlinks.length ?? 0;
  const unres = (n: THubNote) => n.links?.unresolved.length ?? 0;
  const isNew = (n: THubNote) => now - Date.parse(n.createdAt) < 7 * 864e5;
  const links = wikiNotes.reduce((s, n) => s + out(n), 0);
  const unresolved = wikiNotes.reduce((s, n) => s + unres(n), 0);
  const orphanNotes = wikiNotes.filter((n) => out(n) === 0 && back(n) === 0);
  const stale = wikiNotes.filter((n) => now - Date.parse(n.createdAt) > 90 * 864e5).length;
  const contested = proposedNotes.length;
  const lintIssues = orphanNotes.length + unresolved + contested;
  const health =
    wikiNotes.length === 0
      ? 100
      : Math.max(0, Math.round(100 - (lintIssues / Math.max(1, wikiNotes.length)) * 100));
  const bySource = new Map<
    string,
    { name: string; notes: number; threads: number; proposed: number; health: string }
  >();
  for (const r of syncSources) {
    bySource.set(r.source, {
      name: r.source,
      notes: r.notes,
      threads: r.threads,
      proposed: r.proposed,
      health: r.health,
    });
  }
  if (bySource.size === 0) {
    for (const n of notes) {
      const name = n.source ?? 'mindferry';
      const row = bySource.get(name) ?? {
        name,
        notes: 0,
        threads: 0,
        proposed: 0,
        health: 'unknown',
      };
      row.notes += 1;
      if (n.status === 'proposed') row.proposed += 1;
      bySource.set(name, row);
    }
  }
  const rank = (fn: (n: THubNote) => number) =>
    wikiNotes
      .map((n) => ({ title: n.title, cites: fn(n) }))
      .filter((r) => r.cites > 0)
      .sort((a, b) => b.cites - a.cites)
      .slice(0, 5);
  return {
    wiki: wikiNotes.length,
    raw: notes.length + threadCount,
    proposed: contested,
    links,
    unresolved,
    orphans: orphanNotes.length,
    stale,
    contested,
    lintIssues,
    health,
    sources: [...bySource.values()].sort((a, b) => b.notes - a.notes).slice(0, 6),
    topCited: rank(back),
    topCiting: rank(out),
    contestedTitles: proposedNotes.slice(0, 5).map((n) => n.title),
    orphanTitles: orphanNotes.slice(0, 5).map((n) => n.title),
    brokenTitles: wikiNotes
      .filter((n) => unres(n) > 0)
      .slice(0, 5)
      .map((n) => n.title),
    hubs: [
      ...proposedNotes.slice(0, MAX_CONTESTED_HUBS).map((note) => ({
        note,
        degree: out(note) + back(note),
        contested: true,
        isNew: isNew(note),
      })),
      ...wikiNotes
        .map((note) => ({
          note,
          degree: out(note) + back(note),
          contested: false,
          isNew: isNew(note),
        }))
        .sort(
          (a, b) =>
            b.degree - a.degree || Date.parse(b.note.createdAt) - Date.parse(a.note.createdAt),
        ),
    ].slice(0, 14),
  };
}
