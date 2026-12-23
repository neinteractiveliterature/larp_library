import * as Sentry from '@sentry/react-router';
import ballastMiddleware from 'virtual:ballast/middleware';
import { useEffect } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useLoaderData } from 'react-router';
import AppProviders from '~/components/AppProviders';
import { formatPageTitle } from '~/lib/pageTitle';
import RouteErrorDisplay from '~/components/RouteErrorDisplay';
import { userContext } from '~/.server/lib/authContext';
import { abilityMiddleware } from '~/.server/lib/abilityMiddleware';
import type { Route } from './+types/root';

import '~/styles/application.scss';

// pages override this with their own `meta`
export function meta() {
  return [{ title: formatPageTitle() }];
}

// Looks up who's signed in (see ballast.config.ts) and what they may do, before any loader runs
export const middleware: Route.MiddlewareFunction[] = [...ballastMiddleware, abilityMiddleware];

export function loader({ context }: Route.LoaderArgs) {
  return { currentUserId: context.get(userContext)?.id ?? null };
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
        <link rel="manifest" href="/site.webmanifest" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  const { currentUserId } = useLoaderData<typeof loader>();

  useEffect(() => {
    Sentry.setUser(currentUserId == null ? null : { id: String(currentUserId) });
  }, [currentUserId]);

  return (
    <AppProviders>
      <Outlet />
    </AppProviders>
  );
}

/** The last resort: something outside the site layout failed */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <div className="container">
      <RouteErrorDisplay error={error} />
    </div>
  );
}
