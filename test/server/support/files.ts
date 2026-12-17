import { memoryStore } from '@ballast-js/attachments/testing';
import { attachments, blobs } from '~/.server/db/schema';
import { createFiles, PROJECT_FILES } from '~/.server/lib/files.server';
import { db } from './db';

/** The app's file handling over the test database and a store that keeps files in memory */
export function testFiles() {
  const store = memoryStore('https://files.test/');
  return { store, files: createFiles({ db, store }) };
}

/**
 * A file already attached to a project (and in the store, unless `stored` is false), as one uploaded earlier would be. Files
 * are shown in `position` order, then the order they were added in.
 */
export async function attachProjectFile(
  store: ReturnType<typeof memoryStore>,
  projectId: number,
  {
    filename,
    key = `uploads/${filename}`,
    filesize = 1,
    filetype = 'application/pdf',
    uploaderId = null,
    position = 0,
    stored = true,
  }: {
    filename: string;
    key?: string;
    filesize?: number;
    filetype?: string;
    uploaderId?: number | null;
    position?: number;
    stored?: boolean;
  },
) {
  const [blob] = await db
    .insert(blobs)
    .values({ key, filename, contentType: filetype, byteSize: filesize, createdById: uploaderId })
    .returning();
  const [attachment] = await db
    .insert(attachments)
    .values({ ...PROJECT_FILES, recordId: String(projectId), blobId: blob.id, position })
    .returning();
  if (stored) {
    store.upload(key, { contentType: filetype, size: filesize });
  }
  return { blob, attachment };
}
