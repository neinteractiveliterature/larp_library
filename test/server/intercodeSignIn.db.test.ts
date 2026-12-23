// @vitest-environment node
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { accounts, sessions } from '~/.server/db/schema';
import { loader as authApi } from '~/routes/auth/authApi';
import { loader as signInRoute } from '~/routes/auth/signIn';
import { db, resetDb, rollbackDb, setupDb, teardownDb } from './support/db';

vi.mock('~/.server/db', async () => ({ db: (await import('./support/db')).db }));

const pat = { id: 42, email: 'pat@example.com', name: 'Pat' };

let signingKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
let jwks: unknown;

/** Stands in for Intercode, issuing tokens for `pat` and recording what's requested and revoked */
function stubIntercode({ revokeStatus = 200 } = {}) {
  const requested: string[] = [];
  const revoked: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    requested.push(pathname);
    if (pathname === '/oauth/discovery/keys') return Response.json(jwks);
    if (pathname === '/oauth/token') {
      const accessToken = await new SignJWT({ user: pat })
        .setProtectedHeader({ alg: 'RS256' })
        .setExpirationTime('2w')
        .sign(signingKey);
      return Response.json({ access_token: accessToken, refresh_token: 'refresh-123', token_type: 'Bearer' });
    }
    if (pathname === '/oauth/revoke') {
      revoked.push(new URLSearchParams(await request.text()));
      return new Response(null, { status: revokeStatus });
    }
    throw new Error(`Unexpected request to ${request.url}`);
  });
  return { requested, revoked };
}

const cookiesFrom = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');

/** Goes to the sign-in page, then comes back from Intercode as it would after signing in */
async function signIn() {
  const started = await signInRoute({ request: new Request('http://localhost:3042/sign-in') } as Parameters<
    typeof signInRoute
  >[0]);
  const authorizeUrl = new URL(started.headers.get('Location')!);
  const callbackUrl = new URL(authorizeUrl.searchParams.get('redirect_uri')!);
  callbackUrl.searchParams.set('code', 'the-code');
  callbackUrl.searchParams.set('state', authorizeUrl.searchParams.get('state')!);
  await authApi({ request: new Request(callbackUrl, { headers: { cookie: cookiesFrom(started) } }) } as Parameters<
    typeof authApi
  >[0]);
  return { authorizeUrl };
}

describe('signing in with Intercode', () => {
  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    signingKey = privateKey;
    jwks = { keys: [{ ...(await exportJWK(publicKey)), alg: 'RS256', use: 'sig' }] };
    await setupDb();
  });
  afterAll(teardownDb);
  beforeEach(resetDb);
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rollbackDb();
  });

  it('sends the visitor to Intercode with PKCE, without fetching its discovery document', async () => {
    const { requested } = stubIntercode();
    const { authorizeUrl } = await signIn();

    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe('https://intercode.test/oauth/authorize');
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe('http://localhost:3042/api/auth/callback/intercode');
    expect(authorizeUrl.searchParams.get('scope')).toBe('public openid');
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(requested).not.toContain('/.well-known/openid-configuration');
  });

  it('revokes the refresh token straight away, and saves no tokens, even on a second sign-in', async () => {
    const { revoked } = stubIntercode();
    await signIn();
    await signIn();

    expect(revoked.map((params) => Object.fromEntries(params))).toEqual(
      Array(2).fill({
        token: 'refresh-123',
        token_type_hint: 'refresh_token',
        client_id: 'test-app-id',
        client_secret: 'test-app-secret',
      }),
    );
    expect(await db.select().from(accounts)).toMatchObject([
      { accountId: '42', accessToken: null, refreshToken: null, idToken: null },
    ]);
  });

  it('still signs in if revoking fails, and logs it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubIntercode({ revokeStatus: 500 });
    await signIn();

    expect(await db.select().from(sessions)).toHaveLength(1);
    expect(logged).toHaveBeenCalledWith("Couldn't revoke the Intercode token", expect.any(Error));
  });
});
