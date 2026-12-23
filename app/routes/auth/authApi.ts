import { betterAuthRoute } from '@ballast-js/auth/better-auth';
import { auth } from '~/.server/lib/auth.server';

// better-auth's own endpoints (OAuth callbacks, session lookup and so on), all under /api/auth. Exported one at a time:
// React Router's build can't remove a destructured export from the browser bundle.
const authRoute = betterAuthRoute(auth);

export const loader = authRoute.loader;
export const action = authRoute.action;
