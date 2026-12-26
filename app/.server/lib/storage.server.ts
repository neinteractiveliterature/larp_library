import type { FileStore } from '@ballast-js/attachments/pg/server';
import { s3Store } from '@ballast-js/attachments/s3';
import { env } from '~/.server/env';

/** The bucket's name, which has to be set wherever files are stored */
export function bucketName(): string {
  if (!env.AWS_S3_BUCKET) {
    throw new Error('AWS_S3_BUCKET must be set to use file storage');
  }
  return env.AWS_S3_BUCKET;
}

let store: FileStore | undefined;

function getStore(): FileStore {
  store ??= s3Store({ bucket: bucketName(), region: env.AWS_REGION });
  return store;
}

/** The app's file storage: the bucket named by AWS_S3_BUCKET, looked up when first used so that code that only imports this can load without it */
export const bucketStore: FileStore = {
  url: (key) => getStore().url(key),
  keyFromUrl: (url) => getStore().keyFromUrl(url),
  presignUpload: (file) => getStore().presignUpload(file),
  head: (key) => getStore().head(key),
  get: (key) => getStore().get(key),
  put: (object) => getStore().put(object),
  delete: (key) => getStore().delete(key),
  list: (prefix) => getStore().list(prefix),
};
