import { matchesSurface, surfaceOf } from '../surface';

describe('surfaceOf', () => {
  it('keeps a recorded surface', () => {
    expect(surfaceOf('code', 'muse')).toBe('code');
  });

  it('derives the surface from the origin source when none was recorded', () => {
    expect(surfaceOf(undefined, 'claude-code')).toBe('code');
    expect(surfaceOf(undefined, 'agent-ops')).toBe('agent');
    expect(surfaceOf(undefined, 'moc')).toBe('other');
    expect(surfaceOf(undefined, 'muse')).toBe('chat');
    expect(surfaceOf(undefined, 'claude-ai')).toBe('chat');
    expect(surfaceOf(undefined, 'some-import')).toBe('other');
    expect(surfaceOf(undefined, undefined)).toBe('chat');
  });

  it('matches each filter button against real note sources', () => {
    expect(matchesSurface(undefined, 'code', 'claude-code')).toBe(true);
    expect(matchesSurface(undefined, 'agent', 'agent-ops')).toBe(true);
    expect(matchesSurface(undefined, 'other', 'moc')).toBe(true);
    expect(matchesSurface(undefined, 'chat', 'muse')).toBe(true);
    expect(matchesSurface(undefined, 'chat', 'claude-code')).toBe(false);
    expect(matchesSurface(undefined, undefined, 'moc')).toBe(true);
  });
});
