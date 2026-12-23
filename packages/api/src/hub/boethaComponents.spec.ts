import {
  BOETHA_COMPONENTS,
  createHubComponentsHandler,
  getBoethaComponent,
  listBoethaComponents,
  renderComponent,
  renderComponentList,
} from './boethaComponents';

describe('boetha component registry', () => {
  it('has unique ids and the swipe, orb and spring pieces', () => {
    const ids = BOETHA_COMPONENTS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining(['agent-orb', 'swipe-review-card', 'spring-motion', 'agent-card']),
    );
  });

  it('filters by category and renders for MCP', () => {
    expect(listBoethaComponents('review').map((c) => c.id)).toContain('swipe-review-card');
    expect(listBoethaComponents('nope')).toEqual([]);
    expect(renderComponentList()).toContain('agent-orb');
    expect(renderComponent('agent-orb')).toContain('mf-agent-orb');
    expect(renderComponent('missing')).toContain('list_components');
    expect(getBoethaComponent('missing')).toBeNull();
  });

  it('handler lists, gets one, and 404s unknown', async () => {
    const handler = createHubComponentsHandler();
    const run = async (req: object) => {
      const out: { status?: number; body?: unknown } = {};
      const res = {
        status: (s: number) => {
          out.status = s;
          return { json: (b: unknown) => { out.body = b; } };
        },
      };
      await handler(req as never, res as never);
      return out;
    };
    expect((await run({ params: {}, query: {} })).status).toBe(200);
    const one = await run({ params: { id: 'swipe-review-card' }, query: {} });
    expect(one.status).toBe(200);
    expect(JSON.stringify(one.body)).toContain('Undo');
    expect((await run({ params: { id: 'nope' }, query: {} })).status).toBe(404);
  });
});
