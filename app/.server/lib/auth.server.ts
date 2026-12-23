import { currentSecret } from '@ballast-js/auth/better-auth';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { genericOAuth } from 'better-auth/plugins';
import { createRemoteJWKSet } from 'jose';
import { env } from '~/.server/env';
import { db } from '~/.server/db';
import * as schema from '~/.server/db/schema';
import { intercodeProfileFromAccessToken } from '~/.server/lib/intercodeProfile.server';
import { revokeIntercodeToken } from '~/.server/lib/intercodeToken.server';

export const INTERCODE_PROVIDER_ID = 'intercode';

const intercodeKeys = createRemoteJWKSet(new URL('/oauth/discovery/keys', env.INTERCODE_URL));

/** The tokens are revoked at sign-in, so there's nothing worth keeping */
const withoutTokens = async () => ({ data: { accessToken: null, refreshToken: null, idToken: null } });

export const auth = betterAuth({
  // The setting can also carry the previous secret, during a rotation
  secret: currentSecret(env.BETTER_AUTH_SECRET),
  // Set explicitly, not worked out from each request's Host header: the deployed function is behind CloudFront, and the callback
  // URL sent to Intercode must be exactly the one registered there
  baseURL: env.APP_URL_BASE,
  database: drizzleAdapter(db, { provider: 'pg', schema, usePlural: true }),
  advanced: {
    // The tables use integer serial ids (Rails' ids, which existing rows and foreign keys depend on), so better-auth
    // leaves id generation to the database.
    database: { generateId: 'serial' },
  },
  user: {
    // The rest of the users row, which better-auth passes through without owning. Users can't set these themselves.
    additionalFields: {
      firstname: { type: 'string', required: false, input: false },
      lastname: { type: 'string', required: false, input: false },
      admin: { type: 'boolean', required: false, input: false, defaultValue: false },
    },
  },
  databaseHooks: {
    account: { create: { before: withoutTokens }, update: { before: withoutTokens } },
  },
  plugins: [
    genericOAuth({
      config: [
        {
          providerId: INTERCODE_PROVIDER_ID,
          clientId: env.INTERCODE_APP_ID,
          clientSecret: env.INTERCODE_APP_SECRET,
          // Fixed rather than discovered: discovery has no timeout, so a slow Intercode could stall cold starts
          authorizationUrl: new URL('/oauth/authorize', env.INTERCODE_URL).toString(),
          tokenUrl: new URL('/oauth/token', env.INTERCODE_URL).toString(),
          scopes: ['public', 'openid'],
          pkce: true,
          // The Intercode user id: the same value Rails stored in users.uid, so existing users keep their rows.
          accountSubject: ({ profile }) => {
            if (!profile.id) throw new Error('The Intercode profile has no user id');
            return profile.id;
          },
          getUserInfo: async (tokens) => {
            if (!tokens.accessToken) return null;
            try {
              return await intercodeProfileFromAccessToken(tokens.accessToken, intercodeKeys);
            } finally {
              // Revoke the refresh token if there is one: that revokes its access token too
              await revokeIntercodeToken(
                tokens.refreshToken ?? tokens.accessToken,
                tokens.refreshToken ? 'refresh_token' : 'access_token',
                {
                  intercodeUrl: env.INTERCODE_URL,
                  clientId: env.INTERCODE_APP_ID,
                  clientSecret: env.INTERCODE_APP_SECRET,
                },
              );
            }
          },
          mapProfileToUser: (profile) => ({
            firstname: profile.firstname,
            lastname: profile.lastname,
          }),
        },
      ],
    }),
  ],
});
