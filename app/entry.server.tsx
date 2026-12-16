import { PassThrough } from 'node:stream';

import { reactRouterErrors } from '@ballast-js/errors/react-router';
import { sentryAdapter } from '@ballast-js/errors/sentry';
import { createReadableStreamFromReadable } from '@react-router/node';
import * as Sentry from '@sentry/react-router';
import { isbot } from 'isbot';
import type { RenderToPipeableStreamOptions } from 'react-dom/server';
import { renderToPipeableStream } from 'react-dom/server';
import type { EntryContext } from 'react-router';
import { ServerRouter } from 'react-router';
import { env } from '~/.server/env';
import { errors } from '~/.server/errors';

const sentryDebug = !!env.SENTRY_DEBUG_LOGGING;

// Sentry starts when this module loads, so it's ready before any request is handled, and only in the deployed function (where
// AWS_LAMBDA_FUNCTION_NAME is set): not in development or tests, which have no DSN worth reporting to.
if (env.SENTRY_DSN && env.AWS_LAMBDA_FUNCTION_NAME) {
  Sentry.init({ dsn: env.SENTRY_DSN, tracesSampleRate: 1.0, debug: sentryDebug });
  errors.use(sentryAdapter(Sentry));
}

export const streamTimeout = 5_000;

// Take both: `instrumentations` holds each response until the report is sent, before the Lambda can freeze.
// Sentry directly, not errors.report: marking the error unhandled is particular to Sentry.
export const { handleError, instrumentations } = reactRouterErrors(errors, {
  report: (error) => Sentry.captureException(error, { mechanism: { type: 'react-router', handled: false } }),
});

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
) {
  // https://httpwg.org/specs/rfc9110.html#HEAD
  if (request.method.toUpperCase() === 'HEAD') {
    return new Response(null, { status: responseStatusCode, headers: responseHeaders });
  }

  return renderRequest(request, responseStatusCode, responseHeaders, routerContext);
}

function renderRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
) {
  return new Promise<Response>((resolve, reject) => {
    let shellRendered = false;
    const userAgent = request.headers.get('user-agent');

    // Bots (and so search engines) wait for all of the content, rather than the start of the page
    // https://react.dev/reference/react-dom/server/renderToPipeableStream#waiting-for-all-content-to-load-for-crawlers-and-static-generation
    const readyOption: keyof RenderToPipeableStreamOptions =
      userAgent && isbot(userAgent) ? 'onAllReady' : 'onShellReady';

    // Abort the rendering stream after the `streamTimeout` so it has time to flush down the rejected boundaries
    let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(() => abort(), streamTimeout + 1000);

    const { pipe, abort } = renderToPipeableStream(<ServerRouter context={routerContext} url={request.url} />, {
      [readyOption]() {
        shellRendered = true;
        const body = new PassThrough({
          final(callback) {
            // Clear the timeout to prevent retaining the closure and memory leak
            clearTimeout(timeoutId);
            timeoutId = undefined;
            callback();
          },
        });
        const stream = createReadableStreamFromReadable(body);

        responseHeaders.set('Content-Type', 'text/html');

        pipe(body);

        resolve(new Response(stream, { headers: responseHeaders, status: responseStatusCode }));
      },
      onShellError(error: unknown) {
        reject(error);
      },
      onError(error: unknown) {
        responseStatusCode = 500;
        // Log errors from streaming after the shell has gone out. Errors rendering the shell itself reject, and are reported
        // by handleError.
        if (shellRendered) {
          console.error(error);
        }
      },
    });
  });
}
