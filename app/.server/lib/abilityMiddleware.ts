import type { MiddlewareFunction } from 'react-router';
import { abilityContext, userContext } from '~/.server/lib/authContext';
import { loadAbility } from '~/.server/lib/authorization.server';

/** Puts what the signed-in user (or a visitor) may do in context. Runs after the session has been loaded. */
export const abilityMiddleware: MiddlewareFunction<Response> = async ({ context }) => {
  context.set(abilityContext, await loadAbility(context.get(userContext)));
};
