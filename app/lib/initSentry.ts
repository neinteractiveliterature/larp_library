import * as Sentry from '@sentry/browser';
import { isRouteErrorResponse } from 'react-router';

/** What the server writes into the page (see root.tsx) so that Sentry can start before the page hydrates */
export type SentryConfig = {
  dsn?: string | null;
  environment?: string;
  release?: string;
  currentUserId?: number | string | null;
};

export const SENTRY_CONFIG_META_NAME = 'sentry-config';

export function readSentryConfig(): SentryConfig {
  const content = document.querySelector<HTMLMetaElement>(`meta[name="${SENTRY_CONFIG_META_NAME}"]`)?.content;
  return content ? (JSON.parse(content) as SentryConfig) : {};
}

export function initSentry({ dsn, environment, release, currentUserId }: SentryConfig): void {
  if (!dsn) {
    return;
  }

  Sentry.init({ dsn, environment, release });

  if (currentUserId != null) {
    Sentry.setUser({ id: String(currentUserId) });
  }
}

/**
 * Reports an error React Router caught. Its error boundaries keep these from the browser's own error handlers, so
 * Sentry wouldn't otherwise see them.
 */
export function reportRouteError(error: unknown): void {
  // Things that aren't there aren't bugs
  if (isRouteErrorResponse(error) && (error.status === 404 || error.status === 405)) {
    return;
  }

  Sentry.captureException(error, { mechanism: { type: 'react-router', handled: false } });
}
