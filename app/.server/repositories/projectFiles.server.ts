import { and, eq } from 'drizzle-orm';
import type { ReadDb } from '~/.server/db';
import { attachments } from '~/.server/db/schema';
import { PROJECT_FILES } from '~/.server/lib/files.server';
import { findProjectWithBrand } from '~/.server/repositories/projects.server';

const isProjectFile = and(
  eq(attachments.recordType, PROJECT_FILES.recordType),
  eq(attachments.name, PROJECT_FILES.name),
);

/** A file (the id of its attachment) with its project, which has its brand */
export async function findProjectFileWithProject(db: ReadDb, attachmentId: number) {
  const [file] = await db
    .select({ id: attachments.id, projectId: attachments.recordId })
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), isProjectFile));
  if (!file) {
    return undefined;
  }
  const project = await findProjectWithBrand(db, Number(file.projectId));
  return project ? { id: file.id, project } : undefined;
}

export async function countFilesOfProject(db: ReadDb, projectId: number) {
  return db.$count(attachments, and(eq(attachments.recordId, String(projectId)), isProjectFile));
}

/** The ids of a project's files in the order they're shown */
export async function fileIdsInOrder(db: ReadDb, projectId: number): Promise<number[]> {
  const rows = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(and(eq(attachments.recordId, String(projectId)), isProjectFile))
    .orderBy(attachments.position, attachments.id);
  return rows.map((row) => row.id);
}
