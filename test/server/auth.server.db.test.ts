// @vitest-environment node
import { serializeSignedCookie } from 'better-call';
import { createStaticHandler, RouterContextProvider, type MiddlewareFunction } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '~/.server/env';
import { sessions } from '~/.server/db/schema';
import { auth } from '~/.server/lib/auth.server';
import { abilityContext, userContext } from '~/.server/lib/authContext';
import { middleware as rootMiddleware } from '~/root';
import { middleware as signedInMiddleware } from '~/routes/SignedInRoute';
import { db, resetDb, rollbackDb, setupDb, teardownDb } from './support/db';
import { createUser } from './support/factories';

vi.mock('~/.server/db', async () => ({ db: (await import('./support/db')).db }));

const DAY = 24 * 60 * 60 * 1000;

/** Runs a route's middleware as React Router would, for a request to it */
async function request(middleware: MiddlewareFunction<Response>[], url: string, headers: HeadersInit = {}) {
  let context: Readonly<RouterContextProvider> | undefined;
  const handler = createStaticHandler([
    {
      path: '*',
      middleware: middleware as MiddlewareFunction[],
      loader: (args) => {
        context = args.context as Readonly<RouterContextProvider>;
        return null;
      },
    },
  ]);
  const response = (await handler.query(new Request(url, { headers }), {
    requestContext: new RouterContextProvider(),
    generateMiddlewareResponse: async (query) => {
      await query(new Request(url, { headers }));
      return new Response('page');
    },
  })) as Response;
  return { response, context };
}

describe('authentication', () => {
  beforeAll(setupDb);
  afterAll(teardownDb);
  beforeEach(resetDb);
  afterEach(rollbackDb);

  it("renews the browser's session cookie when the session is extended", async () => {
    const user = await createUser();
    // Old enough that Better Auth extends it
    await db.insert(sessions).values({ userId: user.id, token: 'a-token', expiresAt: new Date(Date.now() + 2 * DAY) });
    const { sessionToken } = (await auth.$context).authCookies;
    const cookie = await serializeSignedCookie(sessionToken.name, 'a-token', env.BETTER_AUTH_SECRET);

    const { response, context } = await request(
      rootMiddleware as MiddlewareFunction<Response>[],
      'http://localhost:3042/',
      { cookie: cookie.split(';')[0] },
    );

    expect(context?.get(userContext)?.id).toBe(user.id);

    expect(response.headers.getSetCookie()).toEqual([expect.stringContaining(`${sessionToken.name}=a-token`)]);
  });

  it('counts a visitor without a session as signed out', async () => {
    const { response, context } = await request(
      rootMiddleware as MiddlewareFunction<Response>[],
      'http://localhost:3042/',
    );

    expect(context?.get(userContext)).toBeNull();
    expect(context?.get(abilityContext).can('create', 'Brand')).toBe(false);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('brings a signed-out visitor back to the page, not to the URL React Router fetches its data from', async () => {
    const context = new RouterContextProvider();
    context.set(userContext, null);
    const url = 'http://localhost:3042/brands/new.data?_routes=root';
    const response = await signedInMiddleware[0](
      { request: new Request(url), url: new URL(url), context, params: {}, pattern: '/brands/new' },
      async () => new Response(),
    );

    expect((response as Response).headers.get('Location')).toBe('/sign-in?returnTo=%2Fbrands%2Fnew');
  });
});
