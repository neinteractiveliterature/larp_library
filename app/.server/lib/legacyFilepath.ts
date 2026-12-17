/**
 * The key in the bucket that a `project_files.filepath` refers to. Files recorded before attachments have the bucket name in
 * front (`/bucket/uploads/...`) in some rows, and paths may be percent-encoded. Kept apart from storage.server so that the
 * scripts that check the data can use it without the app's environment.
 */
export function keyFromFilepath(filepath: string): string {
  const withoutBucket = filepath.startsWith('/') ? filepath.replace(/^\/[^/]+\//, '') : filepath;
  return decodeURIComponent(withoutBucket);
}
