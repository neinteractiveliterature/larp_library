import { createAuthContexts } from '@ballast-js/auth';
import type { InferSelectModel } from 'drizzle-orm';
import type { Session } from 'better-auth';
import { createContext } from 'react-router';
import type { users } from '~/.server/db/schema';
import type { AppAbility } from '~/.server/lib/authorization.server';

export type AuthUser = InferSelectModel<typeof users>;

/** The signed-in user (or null) and their session, for this request. Set by the auth() plugin's middleware. */
export const authContexts = createAuthContexts<AuthUser, Session>();
export const { userContext, sessionContext } = authContexts;

/**
 * What the current user may do. Set by abilityMiddleware for every request, so it has no default: reading it somewhere
 * that didn't run should fail loudly rather than quietly grant or deny things.
 *
 * (Only the type comes from authorization.server, so route modules can import this file without pulling server-only code
 * into the browser bundle.)
 */
export const abilityContext = createContext<AppAbility>();
