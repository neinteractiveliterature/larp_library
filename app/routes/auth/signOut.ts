import { redirectWithCookies } from '@ballast-js/auth/server';
import { auth } from '~/.server/lib/auth.server';
import type { Route } from './+types/signOut';

export async function action({ request }: Route.ActionArgs) {
  const response = await auth.api.signOut({ headers: request.headers, asResponse: true });
  return redirectWithCookies('/', response);
}
