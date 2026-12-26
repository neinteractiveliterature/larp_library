import { defineAttachments } from '@ballast-js/attachments';
import { createPgAttachments, type FileStore } from '@ballast-js/attachments/pg/server';
import { db as realDb, type Db } from '~/.server/db';
import { attachments, blobVariants, blobs } from '~/.server/db/schema';
import { bucketStore } from '~/.server/lib/storage.server';

const MEGABYTE = 1024 * 1024;

/**
 * What each kind of record can have attached. Anything an uploader brings is accepted, since projects offer whatever their
 * authors made, up to a size no scenario or handout should reach.
 */
export const attachmentDefinitions = defineAttachments({
  project: { files: { many: true, max: 100, contentTypes: 'any', maxBytes: 500 * MEGABYTE } },
});

/** Where a project's downloads are attached */
export const PROJECT_FILES = { recordType: 'project', name: 'files' } as const;

/** @ballast-js/attachments over a database and a store, plus the store itself for deleting files once a transaction commits */
export function createFiles({ db, store }: { db: Db; store: FileStore }) {
  return {
    ...createPgAttachments<number>({
      db,
      tables: { blobs, attachments, blobVariants },
      definitions: attachmentDefinitions,
      store,
    }),
    store,
  };
}

export type Files = ReturnType<typeof createFiles>;

/** The app's own: the real database and the bucket */
export const files: Files = createFiles({ db: realDb, store: bucketStore });
