import {
  analyticsConfig,
  captureFunnelEvent,
  FUNNEL_EVENTS,
  initAnalytics,
  isSensitiveRoute,
  sanitizeProperties,
} from '../analytics';

describe('analyticsConfig', () => {
  it('is off by default and with placeholder keys', () => {
    expect(analyticsConfig({} as ImportMetaEnv).enabled).toBe(false);
    expect(
      analyticsConfig({
        VITE_POSTHOG_ENABLED: 'true',
        VITE_POSTHOG_KEY: 'phc_REPLACE_WITH_PROJECT_KEY',
      } as ImportMetaEnv).enabled,
    ).toBe(false);
    expect(analyticsConfig({ VITE_POSTHOG_KEY: 'phc_realkey' } as ImportMetaEnv).enabled).toBe(
      false,
    );
  });

  it('turns on only with the flag and a real-looking key', () => {
    const config = analyticsConfig({
      VITE_POSTHOG_ENABLED: 'true',
      VITE_POSTHOG_KEY: 'phc_realkey',
    } as ImportMetaEnv);
    expect(config.enabled).toBe(true);
    expect(config.host).toBe('https://us.i.posthog.com');
  });
});

describe('isSensitiveRoute', () => {
  it('covers chat, library, search, and shared links', () => {
    expect(isSensitiveRoute('/c/new')).toBe(true);
    expect(isSensitiveRoute('/library/abc')).toBe(true);
    expect(isSensitiveRoute('/search')).toBe(true);
    expect(isSensitiveRoute('/share/library/token')).toBe(true);
    expect(isSensitiveRoute('/pricing')).toBe(false);
    expect(isSensitiveRoute('/register')).toBe(false);
  });
});

describe('sanitizeProperties', () => {
  it('keeps only allowlisted short string properties', () => {
    expect(
      sanitizeProperties({
        plan: 'pro',
        interval: 'monthly',
        query: 'my private search',
        email: 'person@example.com',
        method: 42,
      }),
    ).toEqual({ plan: 'pro', interval: 'monthly' });
  });
});

describe('disabled analytics', () => {
  it('does not load the SDK or capture when disabled', () => {
    expect(initAnalytics()).toBe(false);
    expect(() => captureFunnelEvent(FUNNEL_EVENTS.checkoutStarted, { plan: 'pro' })).not.toThrow();
    expect(document.querySelector('script[src*="posthog"]')).toBeNull();
  });
});
