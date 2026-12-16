// @vitest-environment jsdom
const { init, setUser, captureException } = vi.hoisted(() => ({
  init: vi.fn(),
  setUser: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock('@sentry/browser', () => ({ init, setUser, captureException }));

import { initSentry, readSentryConfig, reportRouteError, SENTRY_CONFIG_META_NAME } from '~/lib/initSentry';

describe('initSentry', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does nothing when no DSN is configured', () => {
    initSentry({ dsn: null, currentUserId: 42 });
    initSentry({});
    initSentry({ dsn: '' });

    expect(init).not.toHaveBeenCalled();
    expect(setUser).not.toHaveBeenCalled();
  });

  it('starts Sentry with the configured DSN, environment and release', () => {
    initSentry({ dsn: 'https://key@example.ingest.sentry.io/123', environment: 'production', release: 'abc' });

    expect(init).toHaveBeenCalledWith({
      dsn: 'https://key@example.ingest.sentry.io/123',
      environment: 'production',
      release: 'abc',
    });
    expect(setUser).not.toHaveBeenCalled();
  });

  it('tags errors with the signed-in user', () => {
    initSentry({ dsn: 'https://key@example.ingest.sentry.io/123', currentUserId: 42 });

    expect(setUser).toHaveBeenCalledWith({ id: '42' });
  });
});

describe('readSentryConfig', () => {
  afterEach(() => {
    document.head.innerHTML = '';
  });

  it('reads what the server wrote into the page', () => {
    document.head.innerHTML = `<meta name="${SENTRY_CONFIG_META_NAME}" content='{"dsn":"d","release":"abc"}'>`;

    expect(readSentryConfig()).toEqual({ dsn: 'd', release: 'abc' });
  });

  it('is empty when the page has none', () => {
    expect(readSentryConfig()).toEqual({});
  });
});

describe('reportRouteError', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reports an error', () => {
    const error = new Error('boom');

    reportRouteError(error);

    expect(captureException).toHaveBeenCalledWith(error, { mechanism: { type: 'react-router', handled: false } });
  });

  it.each([404, 405])('does not report a routine %i', (status) => {
    reportRouteError({ status, statusText: '', internal: true, data: null });

    expect(captureException).not.toHaveBeenCalled();
  });
});
