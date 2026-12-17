// Checks the rows of `project_files` before they're copied to attachments (the backfill in app/.server/lib/backfills.ts runs
// on the next deploy's migration), without changing anything. It says whether every file's `filepath` names a key the backfill
// can read, that no two files end up with the same key, and how the stored `url`s look. With --head it also asks the bucket
// whether each file is there, at the size recorded.
//
//   DATABASE_URL=postgres://... yarn tsx scripts/check-project-files.ts
//   DATABASE_URL=postgres://... AWS_S3_BUCKET=... AWS_REGION=... AWS_PROFILE=... yarn tsx scripts/check-project-files.ts --head
//
// (For the production RDS instance, which requires SSL, add `?sslmode=require` to the URL and run with
// NODE_EXTRA_CA_CERTS=./rds-global-bundle.pem.) It exits with 1 if it finds anything the backfill would trip on.
import 'dotenv/config';
import { HeadObjectCommand, NotFound, S3Client } from '@aws-sdk/client-s3';
import { Client } from 'pg';
import { keyFromFilepath } from '../app/.server/lib/legacyFilepath';

const MAX_FILE_BYTES = 500 * 1024 * 1024;
const MAX_FILES_PER_PROJECT = 100;

type Row = {
  id: number;
  project_id: number | null;
  url: string;
  filename: string;
  filetype: string | null;
  filesize: number;
  filepath: string;
};

const problems: string[] = [];
const notes: string[] = [];
const problem = (message: string) => problems.push(message);

function describePath(filepath: string) {
  if (filepath.startsWith('/')) return 'with the bucket name in front';
  if (/%[0-9a-f]{2}/i.test(filepath)) return 'percent-encoded';
  return 'plain';
}

async function main() {
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }
  const head = process.argv.includes('--head');
  const bucket = process.env['AWS_S3_BUCKET'];
  if (head && !bucket) {
    throw new Error('--head needs AWS_S3_BUCKET (and AWS_REGION, and AWS credentials)');
  }

  const client = new Client({ connectionString, options: '-c timezone=UTC' });
  await client.connect();
  let rows: Row[];
  try {
    ({ rows } = await client.query<Row>(
      'SELECT id, project_id, url, filename, filetype, filesize, filepath FROM project_files ORDER BY id',
    ));
  } finally {
    await client.end();
  }

  console.log(`${rows.length} rows in project_files`);

  const byKey = new Map<string, Row[]>();
  const styles = new Map<string, number>();
  const perProject = new Map<number, number>();
  let largest = 0;
  for (const row of rows) {
    styles.set(describePath(row.filepath), (styles.get(describePath(row.filepath)) ?? 0) + 1);
    if (row.project_id === null) {
      problem(`row ${row.id} (${row.filename}) belongs to no project, so it can't be attached`);
    } else {
      perProject.set(row.project_id, (perProject.get(row.project_id) ?? 0) + 1);
    }
    largest = Math.max(largest, row.filesize);
    if (row.filesize > MAX_FILE_BYTES) {
      problem(`row ${row.id} (${row.filename}) is ${row.filesize} bytes, over the new limit of ${MAX_FILE_BYTES}`);
    }

    let key: string;
    try {
      key = keyFromFilepath(row.filepath);
    } catch {
      problem(`row ${row.id}: can't read a key from filepath ${JSON.stringify(row.filepath)}`);
      continue;
    }
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
    if (!key.startsWith('uploads/')) {
      notes.push(`row ${row.id}: key ${JSON.stringify(key)} isn't under uploads/ (fine, but worth a look)`);
    }

    // The stored url should point at the same object as the key, whichever way the bucket is addressed
    let urlPath: string;
    try {
      urlPath = decodeURIComponent(new URL(row.url).pathname.replace(/^\//, ''));
    } catch {
      problem(`row ${row.id}: url ${JSON.stringify(row.url)} isn't a URL`);
      continue;
    }
    // (virtual-hosted URLs have just the key in their path; path-style ones have the bucket name in front of it)
    if (urlPath !== key && !urlPath.endsWith(`/${key}`)) {
      problem(`row ${row.id}: url ${JSON.stringify(row.url)} points somewhere other than key ${JSON.stringify(key)}`);
    }
  }

  for (const [key, same] of byKey) {
    if (same.length > 1) {
      problem(`rows ${same.map((row) => row.id).join(', ')} all name key ${JSON.stringify(key)}`);
    }
  }
  for (const [projectId, count] of perProject) {
    if (count > MAX_FILES_PER_PROJECT) {
      notes.push(
        `project ${projectId} has ${count} files, over the ${MAX_FILES_PER_PROJECT} new uploads allow (existing ones carry over)`,
      );
    }
  }
  console.log(`filepath styles: ${[...styles].map(([style, count]) => `${count} ${style}`).join(', ') || 'none'}`);
  console.log(`largest file: ${largest} bytes (limit ${MAX_FILE_BYTES})`);

  if (head && bucket) {
    const s3 = new S3Client({ region: process.env['AWS_REGION'] ?? 'us-east-1' });
    let checked = 0;
    for (const [key, [row]] of byKey) {
      try {
        const { ContentLength } = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        if (ContentLength !== row.filesize) {
          problem(`row ${row.id}: ${key} is ${ContentLength} bytes in the bucket, ${row.filesize} in the database`);
        }
      } catch (error) {
        if (error instanceof NotFound) {
          problem(`row ${row.id}: ${key} isn't in the bucket`);
        } else {
          throw error;
        }
      }
      checked += 1;
    }
    console.log(`asked the bucket about ${checked} files`);
  }

  for (const note of notes) console.log(`note: ${note}`);
  if (problems.length === 0) {
    console.log('No problems found.');
    return 0;
  }
  for (const found of problems) console.log(`PROBLEM: ${found}`);
  console.log(
    `${problems.length} problem(s). The backfill reports these on deploy and skips them; fix or accept each first.`,
  );
  return 1;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
