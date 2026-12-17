import { abilityContext, userContext } from '~/.server/lib/authContext';
import { completeFileUpload, requestFileUpload } from '~/.server/lib/projectFiles.server';
import { projectIdFromParam } from '~/.server/lib/projects.server';
import type { Route } from './+types/ProjectUploadRoute';

/**
 * A route with no page of its own: the two requests a file upload makes of this server. The browser first says what it is about
 * to send and gets back where to send it (`@ballast-js/attachments`' `directUpload` does this, with no `intent`), sends the
 * file's bytes straight to storage, and then says it's done (`intent: 'complete'`) so the file is added to the project. It
 * answers with JSON, since the browser's upload code calls it directly rather than through a fetcher.
 */
export async function action({ context, params, request }: Route.ActionArgs) {
  const ability = context.get(abilityContext);
  const projectId = projectIdFromParam(params.projectId);
  const body = await request.json();

  const user = context.get(userContext);
  if (!user) {
    throw new Response('Sign in to upload files', { status: 403, statusText: 'Forbidden' });
  }

  if (body.intent === 'complete') {
    const result = await completeFileUpload(ability, user, projectId, body);
    return result.ok ? Response.json({ done: true }) : Response.json({ errors: result.errors }, { status: 422 });
  }

  const result = await requestFileUpload(ability, user, projectId, {
    filename: body.filename,
    filetype: body.contentType,
    filesize: body.byteSize,
  });
  // `error` is what `directUpload` shows the member
  return result.ok
    ? Response.json(result.upload)
    : Response.json({ error: result.errors.join('; '), errors: result.errors }, { status: 422 });
}
