import {
  applyJevSwap,
  decideJevSwap,
  jevRerankCandidates,
  type JevRerankOptions,
} from '../jevRerank';

const candidates = [
  { title: 'Robot ODM', excerpt: 'companion robot manufacturing' },
  { title: 'Other', excerpt: 'unrelated' },
  { title: 'Perficient', excerpt: 'customer acquisition for home services' },
];

const enabled: JevRerankOptions = {
  enabled: true,
  swapMargin: 0.3,
  timeoutMs: 2_000,
  candidateLimit: 20,
  apiKey: 'test-key',
};

function fakeFetch(probabilities: number[]): typeof fetch {
  return jest.fn(async () => ({
    ok: true,
    json: async () => ({
      answers: Object.fromEntries(
        probabilities.map((probability, index) => [`c${index}`, { probability }]),
      ),
    }),
  })) as unknown as typeof fetch;
}

describe('decideJevSwap', () => {
  it('keeps the ranking when the current top wins', () => {
    expect(decideJevSwap([0.9, 0.4, 0.5], 0.3)).toBe(0);
  });

  it('swaps only when the challenger beats the top by the margin', () => {
    expect(decideJevSwap([0.03, 0.2, 0.58], 0.3)).toBe(2);
    // E3 in the A/B: challenger ahead by 0.23 — not enough.
    expect(decideJevSwap([0.59, 0.82], 0.3)).toBe(0);
    expect(decideJevSwap([0.5, 0.8], 0.3)).toBe(1);
  });

  it('handles empty and single-candidate pools', () => {
    expect(decideJevSwap([], 0.3)).toBe(0);
    expect(decideJevSwap([0.9], 0.3)).toBe(0);
  });
});

describe('applyJevSwap', () => {
  it('moves the winner to the front and keeps the rest in order', () => {
    expect(applyJevSwap(['a', 'b', 'c'], 2)).toEqual(['c', 'a', 'b']);
    expect(applyJevSwap(['a', 'b'], 0)).toEqual(['a', 'b']);
  });
});

describe('jevRerankCandidates', () => {
  it('returns the original ranking when disabled or without an API key', async () => {
    const fetchFn = fakeFetch([0.1, 0.2, 0.9]);
    await expect(
      jevRerankCandidates('q', candidates, { ...enabled, enabled: false, fetchFn }),
    ).resolves.toBe(candidates);
    await expect(
      jevRerankCandidates('q', candidates, { ...enabled, apiKey: '', fetchFn }),
    ).resolves.toBe(candidates);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('swaps the top result when Jev is confident', async () => {
    const fetchFn = fakeFetch([0.03, 0.2, 0.58]);
    const result = await jevRerankCandidates('tìm khách hàng sửa chữa nhà', candidates, {
      ...enabled,
      fetchFn,
    });
    expect(result.map((c) => c.title)).toEqual(['Perficient', 'Robot ODM', 'Other']);
    const [, init] = (fetchFn as unknown as jest.Mock).mock.calls[0];
    expect(init.headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('typesafe-ai/jev');
    expect(Object.keys(body.questions)).toHaveLength(3);
  });

  it('fails open on HTTP errors and network failures', async () => {
    const httpError = jest.fn(async () => ({ ok: false, status: 500 })) as unknown as typeof fetch;
    await expect(
      jevRerankCandidates('q', candidates, { ...enabled, fetchFn: httpError }),
    ).resolves.toBe(candidates);
    const networkError = jest.fn(async () => {
      throw new Error('timeout');
    }) as unknown as typeof fetch;
    await expect(
      jevRerankCandidates('q', candidates, { ...enabled, fetchFn: networkError }),
    ).resolves.toBe(candidates);
  });
});
