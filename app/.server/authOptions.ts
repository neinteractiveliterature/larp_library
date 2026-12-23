import { defineAuthOptions } from '@ballast-js/auth/plugin';
import { db } from '~/.server/db';
import { env } from '~/.server/env';
import { auth } from '~/.server/lib/auth.server';
import { authContexts } from '~/.server/lib/authContext';
import { findUserById } from '~/.server/repositories/users.server';

// What the auth() plugin in ballast.config.ts loads the session with
export default defineAuthOptions({
  contexts: authContexts,
  auth,
  secret: env.BETTER_AUTH_SECRET,
  loadUser: ({ user }) => findUserById(db, user.id),
});
