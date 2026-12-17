# Project files

Files attached to projects use [`@ballast-js/attachments`](https://github.com/ballast-js/ballast/tree/main/packages/attachments): the browser uploads straight to S3 with a presigned URL, and the app records a blob (the stored object) and an attachment (its place on the project).

- `app/.server/lib/files.server.ts` defines what a project may have (any content type, 500 MB each, up to 100 files) and the bound `files` instance.
- `app/.server/lib/projectFiles.server.ts` holds the permission checks around upload, delete and reorder.
- Files are public-read and download under their own name (`Content-Disposition: attachment`), as before.

## Moving off `project_files`

The old `project_files` table is kept for now, only so it can be copied:

1. **First deploy** adds `blobs`, `attachments` and `blob_variants`; the migrator then runs the `project-files` backfill (`app/.server/lib/backfills.ts`). It only reads and writes the database: the objects keep their keys, so nothing in S3 moves. It is safe to run again, and it reports rows it can't carry over rather than stopping.
2. **Before that deploy**, check the production data with `scripts/check-project-files.ts` (see the comment at its top). Add `--head` to confirm each key exists in the bucket at the recorded size.
3. **Second deploy** (a later PR) drops `project_files`, its relations and the backfill, once the first has been confirmed working.

Public URLs of old files change from `https://<bucket>.s3.amazonaws.com/<key>` to `https://<bucket>.s3.<region>.amazonaws.com/<key>`; both address the same object.
