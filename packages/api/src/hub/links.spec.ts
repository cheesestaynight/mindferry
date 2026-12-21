import { buildLinkIndex, extractWikilinks, renderMapNote } from './links';

describe('extractWikilinks', () => {
  it('extracts plain, alias and heading links, de-duplicated', () => {
    expect(
      extractWikilinks(
        'See [[MindFerry]] and [[Skyloom|the video tool]] and [[MindFerry#Roadmap]].',
      ),
    ).toEqual(['MindFerry', 'Skyloom']);
  });

  it('extracts bracketed-category titles like [Boetha] ...', () => {
    expect(
      extractWikilinks(
        'See [[[Boetha] 2026-11-20: Ranking round 2 done]] and [[[PetVee] Map|pet map]] and [[Plain]].',
      ),
    ).toEqual(['[Boetha] 2026-11-20: Ranking round 2 done', '[PetVee] Map', 'Plain']);
  });

  it('ignores links inside fenced code blocks', () => {
    expect(extractWikilinks('```\n[[NotALink]]\n```\n[[Real]]')).toEqual(['Real']);
  });

  it('handles empty input', () => {
    expect(extractWikilinks(undefined)).toEqual([]);
    expect(extractWikilinks('')).toEqual([]);
  });
});

describe('buildLinkIndex', () => {
  const notes = [
    { id: '1', title: 'MindFerry', body: 'Links to [[Skyloom]] and [[Missing Note]].' },
    { id: '2', title: 'Skyloom', body: 'Back to [[mindferry]].' },
    { id: '3', title: 'LobbyOne', body: 'Also [[Skyloom]].' },
  ];

  it('computes backlinks case-insensitively and unresolved targets', () => {
    const index = buildLinkIndex(notes);
    expect(index.get('2')?.backlinks).toEqual(['LobbyOne', 'MindFerry']);
    expect(index.get('1')?.backlinks).toEqual(['Skyloom']);
    expect(index.get('1')?.unresolved).toEqual(['Missing Note']);
    expect(index.get('3')?.unresolved).toEqual([]);
  });

  it('does not count a self-link as a backlink', () => {
    const index = buildLinkIndex([{ id: '1', title: 'Loop', body: '[[Loop]]' }]);
    expect(index.get('1')?.backlinks).toEqual([]);
  });
});

describe('renderMapNote', () => {
  it('groups by category, counts backlinks and lists unresolved links deterministically', () => {
    const map = renderMapNote([
      { id: '1', title: 'B Note', body: '[[A Note]] [[Ghost]]', category: 'Ops' },
      { id: '2', title: 'A Note', body: '', category: 'Ops' },
      { id: '3', title: 'C Note', body: '', source: 'muse' },
    ]);
    expect(map).toContain('# Map');
    expect(map).toContain('## Ops');
    expect(map).toContain('- [[A Note]] (1 backlinks)');
    expect(map).toContain('## muse');
    expect(map).toContain('## Unresolved links');
    expect(map).toContain('- [[Ghost]]');
    expect(renderMapNote([])).toContain('0 notes.');
  });
});
