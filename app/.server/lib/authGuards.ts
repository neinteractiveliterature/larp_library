import { createAuthGuards } from '@ballast-js/auth/server';
import { signInPath } from '~/lib/signIn';
import { authContexts } from '~/.server/lib/authContext';

export const { requireSignedIn } = createAuthGuards(authContexts, { signInPath });
