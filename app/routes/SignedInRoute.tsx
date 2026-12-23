import { Outlet } from 'react-router';
import { requireSignedIn } from '~/.server/lib/authGuards';
import type { Route } from './+types/SignedInRoute';

/**
 * Routes under this one are for signed-in users.  A signed-out visitor is sent off to sign in, and brought back to the
 * page they asked for afterward, before any of those routes' loaders run.
 */
export const middleware: Route.MiddlewareFunction[] = [requireSignedIn];

export default function SignedInRoute() {
  return <Outlet />;
}
