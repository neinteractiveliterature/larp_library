# Project files

Files attached to projects use [`@ballast-js/attachments`](https://github.com/ballast-js/ballast/tree/main/packages/attachments): the browser uploads straight to S3 with a presigned URL, and the app records a blob (the stored object) and an attachment (its place on the project).

- `app/.server/lib/files.server.ts` defines what a project may have (any content type, 500 MB each, up to 100 files) and the bound `files` instance.
- `app/.server/lib/projectFiles.server.ts` holds the permission checks around upload, delete and reorder.
- Files are public-read and download under their own name (`Content-Disposition: attachment`), as before.

## History

Files used to live in a `project_files` table, with their own upload code. They were copied into blobs and attachments by a backfill when this moved onto the package (objects kept their keys, so nothing in S3 moved), and the table has since been dropped.

Public URLs of files uploaded before that change are `https://<bucket>.s3.amazonaws.com/<key>` (or path-style); new ones use `https://<bucket>.s3.<region>.amazonaws.com/<key>`. Both address the same object.
