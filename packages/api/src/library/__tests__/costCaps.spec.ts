import type { AppConfig } from '@librechat/data-schemas';
import { computeLlmCostUsd, getLlmUsdPrice } from '../../billing/pricing';
import { getLibraryCostCaps } from '../config';
import {
  checkLlmCostCaps,
  decideLlmCostCap,
  getLlmCostDay,
  getLlmCostTotals,
  isLibraryAskConversation,
  LIBRARY_ASK_CONVERSATION_TAG,
  markLibraryAskConversation,
  recordLlmCost,
} from '../costCaps';

describe('getLlmUsdPrice', () => {
  it('prices the pinned Haiku 4.5 model at $1 in / $5 out per million tokens', () => {
    expect(getLlmUsdPrice('claude-haiku-4-5-20251001')).toEqual({
      inputPerMillion: 1,
      outputPerMillion: 5,
      known: true,
    });
  });

  it('prices any claude-haiku-4-5 model id and strips a provider prefix', () => {
    expect(getLlmUsdPrice('anthropic/claude-haiku-4-5-20251001').known).toBe(true);
    expect(getLlmUsdPrice('claude-haiku-4-5').inputPerMillion).toBe(1);
  });

  it('prices an unknown model conservatively at Sonnet rates and flags it unknown', () => {
    // $0 for unknown models let any unlisted model spend outside the caps.
    expect(getLlmUsdPrice('some-unlisted-model')).toEqual({
      inputPerMillion: 3,
      outputPerMillion: 15,
      known: false,
    });
  });

  it('prices a known-free model at $0', () => {
    expect(getLlmUsdPrice('vendor/model:free')).toEqual({
      inputPerMillion: 0,
      outputPerMillion: 0,
      known: true,
    });
  });
});

describe('computeLlmCostUsd', () => {
  it('computes the Haiku cost of 10,000 input + 1,718 output tokens', () => {
    const { costUsd, knownPrice } = computeLlmCostUsd('claude-haiku-4-5-20251001', 10000, 1718);
    expect(knownPrice).toBe(true);
    expect(costUsd).toBeCloseTo(0.01859, 10);
  });

  it('costs an unknown model at the conservative rate, still flagged unknown', () => {
    expect(computeLlmCostUsd('unlisted-model', 1000, 1000)).toEqual({
      costUsd: 0.018,
      knownPrice: false,
    });
  });
});

describe('getLibraryCostCaps', () => {
  it('defaults to $2/user/day, $10/user/month, $100 deployment/month and $100 lifetime', () => {
    const defaults = {
      perUserDailyUsd: 2,
      perUserMonthlyUsd: 10,
      deploymentMonthlyUsd: 100,
      deploymentTotalUsd: 100,
    };
    expect(getLibraryCostCaps(undefined)).toEqual(defaults);
    expect(getLibraryCostCaps({} as AppConfig)).toEqual(defaults);
  });

  it('honours values from librechat.yaml and keeps the other default', () => {
    const config = {
      contextHub: { library: { costCaps: { perUserDailyUsd: 0.01 } } },
    } as unknown as AppConfig;
    expect(getLibraryCostCaps(config)).toEqual({
      perUserDailyUsd: 0.01,
      perUserMonthlyUsd: 10,
      deploymentMonthlyUsd: 100,
      deploymentTotalUsd: 100,
    });
  });
});

describe('decideLlmCostCap', () => {
  const caps = {
    perUserDailyUsd: 2,
    perUserMonthlyUsd: 10,
    deploymentMonthlyUsd: 100,
    deploymentTotalUsd: 100,
  };
  const totals = {
    userTodayUsd: 0.5,
    userMonthUsd: 3,
    deploymentMonthUsd: 40,
    deploymentTotalUsd: 60,
  };

  it('allows a call under every cap', () => {
    expect(decideLlmCostCap(totals, caps).allowed).toBe(true);
  });

  it('blocks at the per-user daily cap', () => {
    const check = decideLlmCostCap({ ...totals, userTodayUsd: 2 }, caps);
    expect(check).toMatchObject({ allowed: false, scope: 'user', cap: 'user_daily' });
  });

  it('blocks at the per-user monthly cap even under the daily cap', () => {
    const check = decideLlmCostCap({ ...totals, userMonthUsd: 10 }, caps);
    expect(check).toMatchObject({ allowed: false, scope: 'user', cap: 'user_monthly' });
  });

  it('blocks at the deployment monthly cap', () => {
    const check = decideLlmCostCap({ ...totals, deploymentMonthUsd: 100 }, caps);
    expect(check).toMatchObject({ allowed: false, scope: 'deployment', cap: 'deployment_monthly' });
  });

  it('blocks at the deployment lifetime cap', () => {
    const check = decideLlmCostCap({ ...totals, deploymentTotalUsd: 100 }, caps);
    expect(check).toMatchObject({ allowed: false, scope: 'deployment', cap: 'deployment_total' });
  });
});

describe('getLlmCostDay', () => {
  it('uses the UTC calendar day', () => {
    expect(getLlmCostDay(new Date('2026-11-24T02:00:00Z'))).toBe('2026-11-24');
  });
});


describe('getLlmCostTotals + checkLlmCostCaps with a fake collection', () => {
  const fakeCollection = (userTotal: number, deploymentTotal: number) =>
    ({
      aggregate: jest
        .fn()
        .mockReturnValueOnce({ toArray: async () => [{ total: userTotal }] })
        .mockReturnValueOnce({ toArray: async () => [{ total: userTotal }] })
        .mockReturnValueOnce({ toArray: async () => [{ total: deploymentTotal }] })
        .mockReturnValueOnce({ toArray: async () => [{ total: deploymentTotal }] }),
    }) as unknown as Parameters<typeof getLlmCostTotals>[1];

  const caps = {
    perUserDailyUsd: 2,
    perUserMonthlyUsd: 10,
    deploymentMonthlyUsd: 100,
    deploymentTotalUsd: 100,
  };

  it('returns zero totals without a ledger and flags the check', async () => {
    await expect(getLlmCostTotals('u1', null)).resolves.toEqual({
      userTodayUsd: 0,
      userMonthUsd: 0,
      deploymentMonthUsd: 0,
      deploymentTotalUsd: 0,
      userTodayInputTokens: 0,
      userTodayOutputTokens: 0,
    });
    const check = await checkLlmCostCaps('u1', caps, null);
    expect(check.allowed).toBe(true);
    expect(check.ledgerUnavailable).toBe(true);
  });

  it('blocks a user who already spent the daily cap', async () => {
    const check = await checkLlmCostCaps(
      'u1',
      { ...caps, perUserDailyUsd: 0.01 },
      fakeCollection(0.02, 1),
    );
    expect(check).toMatchObject({ allowed: false, scope: 'user', userTodayUsd: 0.02 });
  });

  it('blocks everyone once the deployment total is reached', async () => {
    const check = await checkLlmCostCaps('u1', caps, fakeCollection(0.01, 100));
    expect(check).toMatchObject({ allowed: false, scope: 'deployment' });
  });

  it('sums the user token totals alongside the dollar totals', async () => {
    const totals = await getLlmCostTotals(
      'u1',
      {
        aggregate: jest
          .fn()
          .mockReturnValueOnce({
            toArray: async () => [{ total: 0.02, inputTokens: 100, outputTokens: 50 }],
          })
          .mockReturnValueOnce({ toArray: async () => [{ total: 0.5 }] })
          .mockReturnValueOnce({ toArray: async () => [{ total: 7 }] })
          .mockReturnValueOnce({ toArray: async () => [{ total: 1 }] }),
      } as unknown as Parameters<typeof getLlmCostTotals>[1],
    );
    expect(totals).toEqual({
      userTodayUsd: 0.02,
      userMonthUsd: 0.5,
      deploymentMonthUsd: 7,
      deploymentTotalUsd: 1,
      userTodayInputTokens: 100,
      userTodayOutputTokens: 50,
    });
  });
});

describe('recordLlmCost', () => {
  it('records the computed cost and returns it', async () => {
    const insertOne = jest.fn().mockResolvedValue(undefined);
    const cost = await recordLlmCost(
      {
        userId: 'u1',
        feature: 'summary',
        model: 'claude-haiku-4-5-20251001',
        inputTokens: 10000,
        outputTokens: 1000,
      },
      { insertOne } as unknown as Parameters<typeof recordLlmCost>[1],
    );
    expect(cost).toBeCloseTo(0.015, 10);
    expect(insertOne).toHaveBeenCalledTimes(1);
    const record = insertOne.mock.calls[0][0];
    expect(record).toMatchObject({
      userId: 'u1',
      feature: 'summary',
      costUsd: 0.015,
      knownPrice: true,
      day: getLlmCostDay(),
    });
  });
});

describe('markLibraryAskConversation', () => {
  it('tags the conversation with library-ask', async () => {
    const updateOne = jest.fn().mockResolvedValue(undefined);
    await markLibraryAskConversation(
      'conv-1',
      { updateOne } as unknown as Parameters<typeof markLibraryAskConversation>[1],
    );
    expect(updateOne).toHaveBeenCalledTimes(1);
    expect(updateOne).toHaveBeenCalledWith(
      { conversationId: 'conv-1' },
      { $addToSet: { tags: LIBRARY_ASK_CONVERSATION_TAG } },
    );
  });

  it('does not throw when the collection is unavailable', async () => {
    await expect(markLibraryAskConversation('conv-1', null)).resolves.toBeUndefined();
  });
});

describe('isLibraryAskConversation', () => {
  const fakeConversations = (tags: string[] | undefined) => ({
    findOne: jest.fn().mockResolvedValue(tags === undefined ? null : { tags }),
  });

  it('returns true when the conversation carries the library-ask tag', async () => {
    const conversations = fakeConversations(['library-ask']);
    await expect(
      isLibraryAskConversation(
        'conv-1',
        conversations as unknown as Parameters<typeof isLibraryAskConversation>[1],
      ),
    ).resolves.toBe(true);
    expect(conversations.findOne).toHaveBeenCalledWith(
      { conversationId: 'conv-1' },
      { projection: { tags: 1 } },
    );
  });

  it('returns false when the conversation has other tags', async () => {
    await expect(
      isLibraryAskConversation(
        'conv-1',
        fakeConversations(['other']) as unknown as Parameters<typeof isLibraryAskConversation>[1],
      ),
    ).resolves.toBe(false);
  });

  it('returns false when the conversation is missing', async () => {
    await expect(
      isLibraryAskConversation(
        'conv-1',
        fakeConversations(undefined) as unknown as Parameters<typeof isLibraryAskConversation>[1],
      ),
    ).resolves.toBe(false);
  });

  it('returns false when the collection is unavailable', async () => {
    await expect(isLibraryAskConversation('conv-1', null)).resolves.toBe(false);
  });
});
