// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { attachments, blobs, projectFiles } from '~/.server/db/schema';
import { createFiles } from '~/.server/lib/files.server';
import { backfillProjectFiles } from '~/.server/lib/backfills';
import { memoryStore } from '@ballast-js/attachments/testing';
import { createBrand, createProject, createUser } from '../support/factories';
import { db, resetDb, rollbackDb, setupDb, stubDbTransactions, teardownDb } from '../support/db';

describe('backfillProjectFiles', () => {
  beforeAll(async () => {
    await setupDb();
    stubDbTransactions();
  });
  afterAll(teardownDb);
  beforeEach(resetDb);
  afterEach(rollbackDb);

  const legacyFile = (
    projectId: number | null,
    values: Partial<typeof projectFiles.$inferInsert> & { filename: string },
  ) => ({
    projectId,
    url: `https://bucket.s3.amazonaws.com/uploads/${values.filename}`,
    filesize: 100,
    filepath: `uploads/${values.filename}`,
    ...values,
  });

  const stored = async () =>
    (
      await db
        .select({
          filename: blobs.filename,
          key: blobs.key,
          position: attachments.position,
          recordId: attachments.recordId,
        })
        .from(attachments)
        .innerJoin(blobs, eq(blobs.id, attachments.blobId))
        .orderBy(asc(attachments.recordId), asc(attachments.position))
    ).map((row) => [row.recordId, row.filename, row.key, row.position]);

  it('gives each file a blob and an attachment, in the order they were shown, keeping what it knows about them', async () => {
    const brand = await createBrand();
    const [project, other] = [await createProject(brand.id), await createProject(brand.id)];
    const uploader = await createUser();
    const createdAt = new Date('2020-05-06T07:08:09Z');
    await db.insert(projectFiles).values([
      legacyFile(project.id, { filename: 'second.pdf', position: 2, filetype: 'application/pdf' }),
      legacyFile(project.id, {
        filename: 'first.zip',
        position: 1,
        filetype: 'application/zip',
        filesize: 5000,
        uploaderId: uploader.id,
        createdAt,
      }),
      // never numbered: after the numbered ones, in the order they were added
      legacyFile(project.id, { filename: 'old.txt', position: null, filetype: null }),
      legacyFile(other.id, { filename: 'solo.pdf', position: 4 }),
    ]);

    expect(await backfillProjectFiles(db)).toEqual({ problems: [] });

    expect(await stored()).toEqual([
      [String(project.id), 'first.zip', 'uploads/first.zip', 0],
      [String(project.id), 'second.pdf', 'uploads/second.pdf', 1],
      [String(project.id), 'old.txt', 'uploads/old.txt', 2],
      [String(other.id), 'solo.pdf', 'uploads/solo.pdf', 0],
    ]);
    const [zip] = await db.select().from(blobs).where(eq(blobs.filename, 'first.zip'));
    expect(zip).toMatchObject({ contentType: 'application/zip', byteSize: 5000, createdById: uploader.id, createdAt });
    expect((await db.select().from(blobs).where(eq(blobs.filename, 'old.txt')))[0].contentType).toEqual(
      'application/octet-stream',
    );
  });

  it('reads the key from the path stored with the bucket in front, or percent-encoded', async () => {
    const brand = await createBrand();
    const project = await createProject(brand.id);
    await db.insert(projectFiles).values([
      legacyFile(project.id, {
        filename: 'a.pdf',
        filepath: '/larp-library-production/uploads/1-a/a.pdf',
        position: 1,
      }),
      legacyFile(project.id, { filename: 'My File.pdf', filepath: 'uploads/2-b/My%20File.pdf', position: 2 }),
    ]);

    await backfillProjectFiles(db);

    expect((await db.select({ key: blobs.key }).from(blobs).orderBy(asc(blobs.id))).map((blob) => blob.key)).toEqual([
      'uploads/1-a/a.pdf',
      'uploads/2-b/My File.pdf',
    ]);
  });

  it('does nothing the second time, and picks up files added since', async () => {
    const brand = await createBrand();
    const project = await createProject(brand.id);
    await db.insert(projectFiles).values(legacyFile(project.id, { filename: 'a.pdf', position: 1 }));
    await backfillProjectFiles(db);
    await db.insert(projectFiles).values(legacyFile(project.id, { filename: 'b.pdf', position: 2 }));

    expect(await backfillProjectFiles(db)).toEqual({ problems: [] });
    expect(await backfillProjectFiles(db)).toEqual({ problems: [] });

    expect(await stored()).toEqual([
      [String(project.id), 'a.pdf', 'uploads/a.pdf', 0],
      [String(project.id), 'b.pdf', 'uploads/b.pdf', 1],
    ]);
  });

  it('reports a file it cannot carry over and does the rest', async () => {
    const brand = await createBrand();
    const project = await createProject(brand.id);
    await db.insert(projectFiles).values([
      legacyFile(null, { filename: 'orphan.pdf' }),
      // two rows that name the same stored file once the bucket is taken off
      legacyFile(project.id, { filename: 'a.pdf', filepath: 'uploads/a.pdf', position: 1 }),
      legacyFile(project.id, { filename: 'a-again.pdf', filepath: '/bucket/uploads/a.pdf', position: 2 }),
      legacyFile(project.id, { filename: 'b.pdf', position: 3 }),
    ]);

    const { problems } = await backfillProjectFiles(db);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('belongs to no project');
    // the second of the two was skipped as already done, not an error
    expect((await stored()).map(([, filename]) => filename)).toEqual(['a.pdf', 'b.pdf']);
  });

  it('leaves files that work with the new code: shown, and deletable', async () => {
    const brand = await createBrand();
    const project = await createProject(brand.id, { license: 'cc40_by' });
    await db.insert(projectFiles).values(
      legacyFile(project.id, {
        filename: 'Rules.pdf',
        filepath: '/larp-library-production/uploads/1-a/Rules.pdf',
        position: 1,
        filetype: 'application/pdf',
      }),
    );
    await backfillProjectFiles(db);
    const store = memoryStore('https://files.test/');
    store.upload('uploads/1-a/Rules.pdf', { contentType: 'application/pdf', size: 100 });
    const files = createFiles({ db, store });

    const found = (await files.getAttachments('project', [project.id], 'files', db)).get(String(project.id));
    expect(found).toMatchObject([
      {
        filename: 'Rules.pdf',
        url: 'https://files.test/uploads/1-a/Rules.pdf',
        contentType: 'application/pdf',
        byteSize: 100,
      },
    ]);

    await files.removeAttachment({ recordType: 'project', recordId: project.id, attachmentId: found![0].id }, db);
    expect(store.objects.size).toEqual(0);
  });
});
