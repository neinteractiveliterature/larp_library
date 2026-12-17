import { z } from 'zod';
import { db as realDb, type DbOrTx } from '~/.server/db';
import { moveItem } from '~/.server/db/orderedList.server';
import { findProjectWithBrand } from '~/.server/repositories/projects.server';
import { fileIdsInOrder, findProjectFileWithProject } from '~/.server/repositories/projectFiles.server';
import { failure, type ActionResult } from '~/.server/lib/actionResult.server';
import type { AuthUser } from '~/.server/lib/authContext';
import { projectFileSubject, requireAbility, type AppAbility } from '~/.server/lib/authorization.server';
import { files as realFiles, PROJECT_FILES, type Files } from '~/.server/lib/files.server';

function notFound(): never {
  throw new Response(null, { status: 404, statusText: 'Not Found' });
}

const NEEDS_LICENSE = 'Attaching files is only allowed for projects that specify a license';

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

/** The project, loaded with its brand, or a 404 */
async function loadProject(db: DbOrTx, projectId: unknown) {
  if (!isId(projectId)) {
    notFound();
  }
  const project = await findProjectWithBrand(db, projectId);
  if (!project?.brand) {
    notFound();
  }
  return project;
}

const upload = z.object({
  filename: z.string().trim().min(1, 'Filename is required'),
  filetype: z.string().nullish(),
  filesize: z.number().int(),
});

/**
 * Starts adding a file to a project: records it and gives the browser somewhere to send the file's bytes, which it does directly
 * to storage rather than through this server. It isn't on the project until the upload is reported finished (see
 * `completeFileUpload`). Files are public, as they always have been (anyone can download what a project offers), and are
 * served so browsers save them under their real names.
 */
export async function requestFileUpload(
  ability: AppAbility,
  uploadedBy: Pick<AuthUser, 'id'>,
  projectId: unknown,
  input: unknown,
  { db = realDb, files = realFiles }: { db?: DbOrTx; files?: Pick<Files, 'createDirectUpload'> } = {},
): Promise<ActionResult<{ upload: { blobId: number; uploadUrl: string; headers: Record<string, string> } }>> {
  const project = await loadProject(db, projectId);
  requireAbility(ability, 'create', projectFileSubject({ project }));
  if (!project.license) {
    return failure(NEEDS_LICENSE);
  }

  const parsed = upload.safeParse(input);
  if (!parsed.success) {
    return failure(...parsed.error.issues.map((issue) => issue.message));
  }

  const { filename, filetype, filesize } = parsed.data;
  const result = await files.createDirectUpload(
    {
      filename,
      contentType: filetype ?? '',
      byteSize: filesize,
      createdById: uploadedBy.id,
      download: true,
      publicRead: true,
    },
    db,
  );
  return 'error' in result ? failure(result.error) : { ok: true, upload: result };
}

const finishedUpload = z.object({ blobId: z.number().int() });

/**
 * Adds a file that's been uploaded to the end of the project's list of files, once the browser reports it has finished. What's
 * recorded is what's actually in storage: only the file's own uploader can attach it, it must be there, and its size and type
 * are checked against what the upload was for.
 */
export async function completeFileUpload(
  ability: AppAbility,
  uploadedBy: Pick<AuthUser, 'id'>,
  projectId: unknown,
  input: unknown,
  { db = realDb, files = realFiles }: { db?: DbOrTx; files?: Pick<Files, 'attachBlob'> } = {},
): Promise<ActionResult<{ projectFile: { id: number } }>> {
  const project = await loadProject(db, projectId);
  requireAbility(ability, 'create', projectFileSubject({ project }));
  if (!project.license) {
    return failure(NEEDS_LICENSE);
  }

  const parsed = finishedUpload.safeParse(input);
  if (!parsed.success) {
    return failure('That upload is not valid');
  }
  const result = await files.attachBlob(
    { ...PROJECT_FILES, recordId: project.id, blobId: parsed.data.blobId, actorId: uploadedBy.id },
    db,
  );
  return 'error' in result ? failure(result.error) : { ok: true, projectFile: { id: result.attachment.id } };
}

async function loadFile(db: DbOrTx, fileId: unknown) {
  if (!isId(fileId)) {
    notFound();
  }
  const file = await findProjectFileWithProject(db, fileId);
  if (!file?.project.brand) {
    notFound();
  }
  return { file, project: file.project };
}

/** Deletes a file from the project and from storage, closing up the gap in the order of the others */
export async function deleteProjectFile(
  ability: AppAbility,
  fileId: unknown,
  { db = realDb, files = realFiles }: { db?: DbOrTx; files?: Pick<Files, 'removeAttachment'> } = {},
): Promise<void> {
  const { file, project } = await loadFile(db, fileId);
  requireAbility(ability, 'delete', projectFileSubject({ project }));

  // The file's row and its stored file both go; if the stored file can't be deleted that's logged, not thrown
  await files.removeAttachment({ ...PROJECT_FILES, recordId: project.id, attachmentId: file.id }, db);
}

/** Moves a file to `destinationIndex` (counting from 0) in its project's list of files */
export async function moveProjectFile(
  ability: AppAbility,
  fileId: unknown,
  destinationIndex: unknown,
  { db = realDb, files = realFiles }: { db?: DbOrTx; files?: Pick<Files, 'reorderAttachments'> } = {},
): Promise<void> {
  const { file, project } = await loadFile(db, fileId);
  requireAbility(ability, 'update', projectFileSubject({ project }));
  if (!isId(destinationIndex)) {
    notFound();
  }

  const ids = await fileIdsInOrder(db, project.id);
  await files.reorderAttachments(
    { ...PROJECT_FILES, recordId: project.id, orderedIds: moveItem(ids, ids.indexOf(file.id), destinationIndex) },
    db,
  );
}
