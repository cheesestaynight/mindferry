import { autoCategory, conflictCopyName, mocDue, reviewTransition, syncBoard, tokenAllowed, trustScore, vaultDecision } from './secondBrain';

describe('secondBrain batch', () => {
  it('review queue only decides proposals', () => {
    expect(reviewTransition('proposed', 'approve')).toBe('approved');
    expect(reviewTransition('proposed', 'reject')).toBe('rejected');
    expect(() => reviewTransition('approved', 'approve')).toThrow();
  });
  it('moc weekly due', () => {
    const now = new Date('2026-12-20T00:00:00Z');
    expect(mocDue(undefined, now)).toBe(true);
    expect(mocDue(new Date('2026-12-19T00:00:00Z'), now, 'a', 'a')).toBe(false);
    expect(mocDue(new Date('2026-12-19T00:00:00Z'), now, 'a', 'b')).toBe(true);
  });
  it('sync board flags stale', () => {
    const b = syncBoard([{ source: 'muse', notes: 2, threads: 1, proposed: 1, lastAt: new Date('2026-12-01') }], new Date('2026-12-20'));
    expect(b[0].health).toBe('stale');
  });
  it('auto taxonomy abstains on ambiguity', () => {
    expect(autoCategory('MindFerry kit', 'n8n workflow')).toBe('Boetha & MindFerry');
    expect(autoCategory('x', 'mindferry polymarket')).toBeUndefined();
  });
  it('scoped token and trust', () => {
    const t = { project: 'boetha', scopes: ['read'], issuedAt: 0, ttlMs: 1000, secretHash: 'x' };
    expect(tokenAllowed(t, 'boetha', 'read', 500)).toBe(true);
    expect(tokenAllowed(t, 'other', 'read', 500)).toBe(false);
    expect(trustScore([{ ok: false, at: 0 }], 0)).toBeLessThan(0.5);
  });
  it('vault conflicts never overwrite', () => {
    const base = { hash: 'a', updatedAt: 1 };
    expect(vaultDecision(base, { hash: 'b', updatedAt: 2 }, base)).toBe('push');
    expect(vaultDecision(base, base, { hash: 'c', updatedAt: 2 })).toBe('pull');
    expect(vaultDecision(base, { hash: 'b', updatedAt: 2 }, { hash: 'c', updatedAt: 3 })).toBe('conflict');
    expect(conflictCopyName('Map.md', new Date('2026-12-20'))).toBe('Map.conflict-2026-12-20.md');
  });
});
