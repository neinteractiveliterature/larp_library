import type { Backfills, BackfillReport } from '@ballast-js/database/migrator';
import { sql } from 'drizzle-orm';
import { db as realDb, type DbOrTx } from '~/.server/db';
import { attachments, blobs, projectFiles } from '~/.server/db/schema';
import { PROJECT_FILES } from '~/.server/lib/files.server';
import { keyFromFilepath } from '~/.server/lib/legacyFilepath';

/**
 * Gives every row of `project_files` (what a project's downloads were kept in before attachments) a blob and an attachment,
 * keeping its order, uploader, size, type and dates. A row whose file already has a blob (by the key its `filepath` names)
 * is left alone, so this does nothing once it has run, and it's safe to run again after a partial failure.
 *
 * It only touches the database: the files themselves stay where they are, under the keys they already have, so the
 * `project_files` row's `url` isn't used. Anything it can't carry over is reported rather than stopping the rest.
 *
 * Delete this, and `project_files` with it, once every environment has been through it.
 */
export async function backfillProjectFiles(db: DbOrTx = realDb): Promise<BackfillReport> {
  const problems: string[] = [];

  const known = new Set((await db.select({ key: blobs.key }).from(blobs)).map((blob) => blob.key));
  const rows = await db
    .select()
    .from(projectFiles)
    .orderBy(sql`project_id`, sql`position nulls last`, projectFiles.id);

  // Positions count from 0 within a project, in the order its files were shown
  const next = new Map<number, number>();
  const existing = await db
    .select({ projectId: attachments.recordId, count: sql<number>`count(*)::int` })
    .from(attachments)
    .where(sql`${attachments.recordType} = ${PROJECT_FILES.recordType} and ${attachments.name} = ${PROJECT_FILES.name}`)
    .groupBy(attachments.recordId);
  for (const { projectId, count } of existing) {
    next.set(Number(projectId), count);
  }

  for (const file of rows) {
    if (file.projectId === null) {
      problems.push(`project_files ${file.id} (${file.filename}) belongs to no project`);
      continue;
    }
    let key: string;
    try {
      key = keyFromFilepath(file.filepath);
    } catch {
      problems.push(`project_files ${file.id}: can't read the key in ${JSON.stringify(file.filepath)}`);
      continue;
    }
    if (known.has(key)) {
      continue;
    }

    try {
      await db.transaction(async (tx) => {
        const [blob] = await tx
          .insert(blobs)
          .values({
            key,
            filename: file.filename.slice(0, 255),
            contentType: file.filetype || 'application/octet-stream',
            byteSize: file.filesize,
            createdById: file.uploaderId,
            createdAt: file.createdAt,
          })
          .returning({ id: blobs.id });
        const position = next.get(file.projectId!) ?? 0;
        await tx.insert(attachments).values({
          ...PROJECT_FILES,
          recordId: String(file.projectId),
          blobId: blob.id,
          position,
          createdAt: file.createdAt,
        });
        next.set(file.projectId!, position + 1);
      });
      known.add(key);
    } catch (error) {
      problems.push(`project_files ${file.id} (${key}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { problems };
}

/** Run by the migrator after every deploy's SQL, in order (see ~/.server/handlers/migrate) */
export const backfills: Backfills = [['project-files', () => backfillProjectFiles()]];
