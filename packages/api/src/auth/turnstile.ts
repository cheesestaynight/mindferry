/**
 * Cloudflare Turnstile server-side verification for registration.
 *
 * The widget alone is decorative: until the token is verified here, a bot
 * can POST straight to /api/auth/register and skip the challenge entirely.
 * Verification is active only when TURNSTILE_SECRET_KEY is set in the
 * server env; without it this returns { ok: true, skipped: true } so an
 * unconfigured deployment behaves exactly as before. To enable: create a
 * Turnstile widget in the Cloudflare dashboard for the app domain, put the
 * site key in librechat.yaml (`turnstile.siteKey`, shown to the client)
 * and the secret key in the server env as TURNSTILE_SECRET_KEY (never in
 * librechat.yaml, which is client-visible config).
 */

export const TURNSTILE_SITEVERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export type TurnstileVerifyResult =
  | { ok: true; skipped: boolean }
  | { ok: false; error: 'missing_token' | 'verification_failed' | 'verification_unavailable' };

export interface TurnstileVerifyOptions {
  secret?: string;
  token?: string;
  remoteIp?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export async function verifyTurnstileToken(
  options: TurnstileVerifyOptions,
): Promise<TurnstileVerifyResult> {
  const secret = options.secret ?? process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return { ok: true, skipped: true };
  }
  if (!options.token) {
    return { ok: false, error: 'missing_token' };
  }
  const fetchFn = options.fetchFn ?? fetch;
  const body = new URLSearchParams({ secret, response: options.token });
  if (options.remoteIp) {
    body.set('remoteip', options.remoteIp);
  }
  let response: Response;
  try {
    response = await fetchFn(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
    });
  } catch {
    return { ok: false, error: 'verification_unavailable' };
  }
  if (!response.ok) {
    return { ok: false, error: 'verification_unavailable' };
  }
  const data = (await response.json().catch(() => null)) as { success?: unknown } | null;
  return data?.success === true
    ? { ok: true, skipped: false }
    : { ok: false, error: 'verification_failed' };
}
