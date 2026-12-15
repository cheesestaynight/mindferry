import { verifyTurnstileToken } from './turnstile';

function fakeFetch(result: { ok: boolean; body?: unknown }): typeof fetch {
  return jest.fn(async () => ({
    ok: result.ok,
    json: async () => result.body,
  })) as unknown as typeof fetch;
}

describe('verifyTurnstileToken', () => {
  it('skips verification when no secret is configured (current behavior)', async () => {
    const fetchFn = fakeFetch({ ok: true, body: { success: true } });
    await expect(verifyTurnstileToken({ secret: '', token: undefined, fetchFn })).resolves.toEqual({
      ok: true,
      skipped: true,
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rejects a missing token when a secret is configured', async () => {
    await expect(verifyTurnstileToken({ secret: 's3cret', token: undefined })).resolves.toEqual({
      ok: false,
      error: 'missing_token',
    });
  });

  it('accepts a token Cloudflare verifies', async () => {
    const fetchFn = fakeFetch({ ok: true, body: { success: true } });
    await expect(
      verifyTurnstileToken({ secret: 's3cret', token: 'tok', remoteIp: '203.0.113.7', fetchFn }),
    ).resolves.toEqual({ ok: true, skipped: false });
    const [, init] = (fetchFn as unknown as jest.Mock).mock.calls[0];
    const body = init.body as URLSearchParams;
    expect(body.get('secret')).toBe('s3cret');
    expect(body.get('response')).toBe('tok');
    expect(body.get('remoteip')).toBe('203.0.113.7');
  });

  it('rejects a token Cloudflare refuses', async () => {
    const fetchFn = fakeFetch({ ok: true, body: { success: false } });
    await expect(
      verifyTurnstileToken({ secret: 's3cret', token: 'tok', fetchFn }),
    ).resolves.toEqual({ ok: false, error: 'verification_failed' });
  });

  it('fails closed when siteverify is unreachable', async () => {
    const fetchFn = jest.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    await expect(
      verifyTurnstileToken({ secret: 's3cret', token: 'tok', fetchFn }),
    ).resolves.toEqual({ ok: false, error: 'verification_unavailable' });
  });
});
