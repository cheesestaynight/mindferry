'use strict';

/**
 * Focused tests for api/server/scripts/weekly-moc.js (weekly Map/MOC
 * regeneration). The script's pure helpers are tested with plain note
 * records and fakes for renderWeeklyMap/mocDue mirroring
 * packages/api/src/hub/secondBrain.ts; no live MongoDB is needed because
 * the database connection only happens inside main().
 */

const {
  MAP_SOURCE,
  parseArgs,
  findMapNote,
  parseRenderedAt,
  stripMarker,
  withMarker,
  planMoc,
  applyMoc,
} = require('../weekly-moc');

const NOW = new Date('2026-12-20T03:17:00.000Z');

// Fakes mirroring secondBrain.ts: renderWeeklyMap renders approved notes
// only; mocDue is missing/stale(>=7d)/drifted.
const renderWeeklyMap = (notes) =>
  '# Map\n\n' +
  notes
    .filter((n) => (n.status ?? 'approved') === 'approved')
    .map((n) => '- [[' + n.title + ']]')
    .join('\n') +
  '\n';
const mocDue = (lastRenderedAt, now, current, next) => {
  if (!lastRenderedAt || now.getTime() - lastRenderedAt.getTime() >= 7 * 864e5) return true;
  return current !== undefined && next !== undefined && current !== next;
};

function note(overrides = {}) {
  return { id: 'n1', title: 'Alpha', text: 'body', status: 'approved', ...overrides };
}

function plan(notes, overrides = {}) {
  return planMoc(notes, {
    title: 'Map',
    now: NOW,
    force: false,
    renderWeeklyMap,
    mocDue,
    ...overrides,
  });
}

describe('weekly-moc parseArgs', () => {
  it('defaults to the owner account and no flags', () => {
    expect(parseArgs([])).toMatchObject({ user: null, title: 'Map', check: false, dryRun: false });
  });
  it('rejects unknown args and malformed user ids', () => {
    expect(parseArgs(['--nope']).error).toMatch(/unknown/);
    expect(parseArgs(['--user', 'xyz']).error).toMatch(/ObjectId/);
    expect(parseArgs(['--user', '6ab749ca509ec21a7a2594e9']).user).toBe('6ab749ca509ec21a7a2594e9');
  });
});

describe('weekly-moc render marker', () => {
  it('round-trips and strips cleanly', () => {
    const body = withMarker('# Map\n\n0 notes.\n', NOW);
    expect(parseRenderedAt(body)).toEqual(NOW);
    expect(stripMarker(body)).toBe('# Map\n\n0 notes.\n');
    expect(parseRenderedAt('# Map\n')).toBeUndefined();
    expect(parseRenderedAt('<!-- moc-rendered: not-a-date -->')).toBeUndefined();
  });
});

describe('weekly-moc planMoc', () => {
  it('is due when the map note is missing, excluding proposed notes', () => {
    const result = plan([note(), note({ id: 'n2', title: 'Draft', status: 'proposed' })]);
    expect(result).toMatchObject({ due: true, reason: 'missing', existing: null, inputCount: 2 });
    expect(result.body).toContain('- [[Alpha]]');
    expect(result.body).not.toContain('Draft');
    expect(parseRenderedAt(result.body)).toEqual(NOW);
  });

  it('is not due when fresh and undrifted, and excludes itself from input', () => {
    const first = plan([note()]);
    const stored = note({ id: 'map1', title: 'Map', text: first.body, source: MAP_SOURCE });
    const result = plan([note(), stored], { now: new Date('2026-12-21T03:17:00.000Z') });
    expect(result).toMatchObject({ due: false, reason: 'not due', inputCount: 1 });
    expect(result.existing.id).toBe('map1');
  });

  it('is due on content drift and on staleness', () => {
    const first = plan([note()]);
    const stored = note({ id: 'map1', title: 'Map', text: first.body, source: MAP_SOURCE });
    const drifted = plan([note(), note({ id: 'n2', title: 'Beta' }), stored], {
      now: new Date('2026-12-21T03:17:00.000Z'),
    });
    expect(drifted).toMatchObject({ due: true, reason: 'content drifted' });
    const stale = plan([note(), stored], { now: new Date('2026-12-28T03:17:00.000Z') });
    expect(stale).toMatchObject({ due: true, reason: 'stale (>=7d)' });
  });

  it('never adopts a human note that happens to be titled Map', () => {
    const human = note({ id: 'h1', title: 'Map', text: 'my own map', source: 'muse' });
    expect(findMapNote([human], 'Map')).toBeNull();
    expect(plan([human])).toMatchObject({ due: true, reason: 'missing', existing: null });
  });

  it('--force overrides a fresh, undrifted map', () => {
    const first = plan([note()]);
    const stored = note({ id: 'map1', title: 'Map', text: first.body, source: MAP_SOURCE });
    expect(plan([note(), stored], { force: true })).toMatchObject({ due: true, reason: 'forced' });
  });
});

describe('weekly-moc applyMoc', () => {
  it('creates the map note the first time, updates it after', async () => {
    const calls = [];
    const methods = {
      appendHubNote: async (userId, input) => calls.push(['append', userId, input]),
      updateHubNote: async (userId, id, patch) => {
        calls.push(['update', userId, id, patch]);
        return { id };
      },
    };
    const created = plan([note()]);
    await expect(applyMoc(methods, 'u1', 'Map', created)).resolves.toBe('created');
    expect(calls[0][2]).toMatchObject({ title: 'Map', source: MAP_SOURCE, status: 'approved' });

    const stored = note({ id: 'map1', title: 'Map', text: created.body, source: MAP_SOURCE });
    const updated = plan([note(), stored], { force: true });
    await expect(applyMoc(methods, 'u1', 'Map', updated)).resolves.toBe('updated');
    expect(calls[1]).toEqual(['update', 'u1', 'map1', { text: updated.body }]);
  });
});
