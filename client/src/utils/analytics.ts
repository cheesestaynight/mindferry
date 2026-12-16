/**
 * PostHog product analytics for MindFerry (prepared 2026-12-15).
 *
 * Default OFF. Nothing loads and no request is sent until both build-time
 * variables are set for the client build:
 *   VITE_POSTHOG_ENABLED=true
 *   VITE_POSTHOG_KEY=phc_<project API key from PostHog project settings>
 * Optional: VITE_POSTHOG_HOST (defaults to https://us.i.posthog.com;
 * use https://eu.i.posthog.com for an EU project).
 *
 * Privacy contract, do not loosen without a privacy review:
 * - Autocapture is OFF everywhere. Only the allowlisted funnel events below
 *   are ever captured, with allowlisted properties only.
 * - No chat text, Library content, search query text, email, name, or token
 *   is ever sent as an event property.
 * - Session replay masks all text and all inputs, and recording is stopped
 *   entirely on chat, Library, search, and shared-link routes.
 * - Pageviews are not auto-captured, so conversation and document IDs in
 *   URLs never leave the browser.
 */

export const FUNNEL_EVENTS = {
  inviteAccepted: 'invite_accepted',
  firstLibrarySearch: 'first_library_search',
  checkoutStarted: 'checkout_started',
} as const;

export type FunnelEvent = (typeof FUNNEL_EVENTS)[keyof typeof FUNNEL_EVENTS];

/** Only these property keys may leave the browser, with string values only. */
const ALLOWED_PROPERTIES = new Set(['plan', 'interval', 'method']);

const SENSITIVE_ROUTE_PREFIXES = ['/c', '/library', '/search', '/share'];

type PostHogClient = {
  init: (key: string, options: Record<string, unknown>) => void;
  capture: (event: string, properties?: Record<string, string>) => void;
  startSessionRecording: () => void;
  stopSessionRecording: () => void;
};

declare global {
  interface Window {
    posthog?: PostHogClient;
  }
}

let initialized = false;
let ready = false;
const pending: Array<[FunnelEvent, Record<string, string>]> = [];

export function analyticsConfig(env: ImportMetaEnv = import.meta.env): {
  enabled: boolean;
  key: string;
  host: string;
} {
  const key = (env.VITE_POSTHOG_KEY ?? '').trim();
  const host = (env.VITE_POSTHOG_HOST ?? '').trim() || 'https://us.i.posthog.com';
  const enabled =
    env.VITE_POSTHOG_ENABLED === 'true' && key.startsWith('phc_') && !key.includes('REPLACE');
  return { enabled, key, host };
}

export function isSensitiveRoute(pathname: string): boolean {
  return SENSITIVE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function sanitizeProperties(
  properties: Record<string, unknown> = {},
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(properties)) {
    if (ALLOWED_PROPERTIES.has(name) && typeof value === 'string' && value.length <= 32) {
      clean[name] = value;
    }
  }
  return clean;
}

function applyRouteGuard(): void {
  const posthog = window.posthog;
  if (!posthog) {
    return;
  }
  if (isSensitiveRoute(window.location.pathname)) {
    posthog.stopSessionRecording();
  } else {
    posthog.startSessionRecording();
  }
}

function watchRouteChanges(): void {
  const notify = () => window.setTimeout(applyRouteGuard, 0);
  window.addEventListener('popstate', notify);
  const originalPushState = window.history.pushState.bind(window.history);
  window.history.pushState = (...args: Parameters<History['pushState']>) => {
    originalPushState(...args);
    notify();
  };
  const originalReplaceState = window.history.replaceState.bind(window.history);
  window.history.replaceState = (...args: Parameters<History['replaceState']>) => {
    originalReplaceState(...args);
    notify();
  };
}

/** Loads the PostHog SDK from PostHog's CDN. No-op unless explicitly enabled. */
export function initAnalytics(): boolean {
  if (initialized || typeof window === 'undefined') {
    return initialized;
  }
  const { enabled, key, host } = analyticsConfig();
  if (!enabled) {
    return false;
  }
  initialized = true;

  const script = document.createElement('script');
  script.async = true;
  script.src = `${host}/static/array.js`;
  script.onload = () => {
    window.posthog?.init(key, {
      api_host: host,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      person_profiles: 'identified_only',
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: '*',
        blockClass: 'ph-no-capture',
      },
      loaded: () => {
        ready = true;
        watchRouteChanges();
        applyRouteGuard();
        for (const [event, properties] of pending.splice(0)) {
          window.posthog?.capture(event, properties);
        }
      },
    });
  };
  document.head.appendChild(script);
  return true;
}

/** Captures one allowlisted funnel event. Safe to call when disabled. */
export function captureFunnelEvent(
  event: FunnelEvent,
  properties: Record<string, unknown> = {},
): void {
  if (!initialized || typeof window === 'undefined') {
    return;
  }
  const clean = sanitizeProperties(properties);
  if (!ready || !window.posthog) {
    pending.push([event, clean]);
    return;
  }
  window.posthog.capture(event, clean);
}

const FIRST_SEARCH_FLAG = 'mindferry.analytics.firstLibrarySearchSent';

/** Fires first_library_search once per browser. Never sends the query text. */
export function trackFirstLibrarySearch(): void {
  if (!initialized) {
    return;
  }
  try {
    if (window.localStorage.getItem(FIRST_SEARCH_FLAG)) {
      return;
    }
    window.localStorage.setItem(FIRST_SEARCH_FLAG, '1');
  } catch {
    return;
  }
  captureFunnelEvent(FUNNEL_EVENTS.firstLibrarySearch);
}
