// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { attachments, blobs } from '~/.server/db/schema';
import { addMember, createBrand, createProject, createUser, responseStatus } from '../support/factories';
import { db, resetDb, rollbackDb, setupDb, stubDbTransactions, teardownDb } from '../support/db';
import { attachProjectFile, testFiles } from '../support/files';
import { buildAbility, loadAbility } from '~/.server/lib/authorization.server';
import {
  completeFileUpload,
  deleteProjectFile,
  moveProjectFile,
  requestFileUpload,
} from '~/.server/lib/projectFiles.server';

describe('project files', () => {
  beforeAll(async () => {
    await setupDb();
    stubDbTransactions();
  });
  afterAll(teardownDb);
  beforeEach(resetDb);
  afterEach(rollbackDb);

  /** A licensed project with a member, who's the one acting */
  async function setup({ license = 'cc40_by' as string | null } = {}) {
    const brand = await createBrand();
    const member = await createUser();
    await addMember(brand.id, member.id);
    const project = await createProject(brand.id, { license });
    return { brand, member, project, ability: await loadAbility(member, {}, db), ...testFiles() };
  }

  /** The files of every project, with where they are in their project's list */
  const positions = async () =>
    (
      await db
        .select({ filename: blobs.filename, position: attachments.position })
        .from(attachments)
        .innerJoin(blobs, eq(blobs.id, attachments.blobId))
        .orderBy(asc(attachments.position), asc(attachments.id))
    ).map((f) => [f.filename, f.position]);

  describe('requesting an upload', () => {
    it('records the file and gives the browser somewhere to send it, to be downloaded under its own name and public', async () => {
      const { member, project, ability, files, store } = await setup();
      const presign = vi.spyOn(store, 'presignUpload');

      const result = await requestFileUpload(
        ability,
        member,
        project.id,
        { filename: 'Rules of Play.pdf', filetype: 'application/pdf', filesize: 1234 },
        { db, files },
      );

      expect(result).toMatchObject({
        ok: true,
        upload: { blobId: expect.any(Number), uploadUrl: expect.stringContaining('https://files.test/uploads/') },
      });
      expect(presign).toHaveBeenCalledWith(
        expect.objectContaining({
          contentType: 'application/pdf',
          byteSize: 1234,
          contentDisposition: `attachment; filename="Rules of Play.pdf"; filename*=UTF-8''Rules%20of%20Play.pdf`,
          publicRead: true,
        }),
      );
      expect(await db.select().from(blobs)).toMatchObject([
        { filename: 'Rules of Play.pdf', contentType: 'application/pdf', byteSize: 1234, createdById: member.id },
      ]);
      // nothing is on the project until the upload is reported finished
      expect(await db.$count(attachments)).toEqual(0);
    });

    it('treats a file of unknown type as a generic one', async () => {
      const { member, project, ability, files } = await setup();

      await requestFileUpload(ability, member, project.id, { filename: 'mystery', filesize: 10 }, { db, files });

      expect((await db.select().from(blobs))[0].contentType).toEqual('application/octet-stream');
    });

    it('refuses a file bigger than a project may have, or an empty one', async () => {
      const { member, project, ability, files } = await setup();

      for (const filesize of [0, 500 * 1024 * 1024 + 1]) {
        expect(
          await requestFileUpload(ability, member, project.id, { filename: 'a.zip', filesize }, { db, files }),
        ).toEqual({ ok: false, errors: ['Files can be at most 500 MB'] });
      }
      expect(await db.$count(blobs)).toEqual(0);
    });

    it('is refused for a project with no license, as Rails refused attaching files to one', async () => {
      const { member, project, ability, files } = await setup({ license: null });

      expect(
        await requestFileUpload(ability, member, project.id, { filename: 'a.pdf', filesize: 1 }, { db, files }),
      ).toEqual({ ok: false, errors: ['Attaching files is only allowed for projects that specify a license'] });
      expect(await db.$count(blobs)).toEqual(0);
    });

    it('needs a filename', async () => {
      const { member, project, ability, files } = await setup();

      expect(
        await requestFileUpload(ability, member, project.id, { filename: '  ', filesize: 1 }, { db, files }),
      ).toMatchObject({ ok: false });
    });

    it('is forbidden to anyone who is not a member or a site administrator', async () => {
      const { project, files } = await setup();
      const outsider = await createUser();
      const input = { filename: 'a.pdf', filesize: 1 };

      expect(
        await responseStatus(
          requestFileUpload(await loadAbility(outsider, {}, db), outsider, project.id, input, { db, files }),
        ),
      ).toEqual(403);
      expect(
        await responseStatus(requestFileUpload(buildAbility(null), outsider, project.id, input, { db, files })),
      ).toEqual(403);
      expect(
        await responseStatus(
          requestFileUpload(buildAbility({ id: 1, admin: true }), outsider, 999999, input, { db, files }),
        ),
      ).toEqual(404);
    });
  });

  describe('completing an upload', () => {
    /** Requests an upload and sends the file, as the browser does, returning the blob's id */
    async function uploaded(
      { member, project, ability, files, store }: Awaited<ReturnType<typeof setup>>,
      filename: string,
      filesize: number,
      filetype = 'application/pdf',
    ) {
      const request = await requestFileUpload(
        ability,
        member,
        project.id,
        { filename, filetype, filesize },
        { db, files },
      );
      if (!request.ok) {
        throw new Error(request.errors.join('; '));
      }
      const [blob] = await db.select().from(blobs).where(eq(blobs.id, request.upload.blobId));
      store.upload(blob.key, { contentType: filetype, size: filesize });
      return request.upload.blobId;
    }

    it('adds the file to the end of the list', async () => {
      const context = await setup();
      const { member, project, ability, files } = context;

      const first = await completeFileUpload(
        ability,
        member,
        project.id,
        { blobId: await uploaded(context, 'first.pdf', 1234) },
        { db, files },
      );
      const second = await completeFileUpload(
        ability,
        member,
        project.id,
        { blobId: await uploaded(context, 'second.pdf', 99) },
        { db, files },
      );

      expect(first.ok && second.ok).toBe(true);
      expect(await positions()).toEqual([
        ['first.pdf', 0],
        ['second.pdf', 1],
      ]);
      expect(await db.select().from(attachments)).toMatchObject([
        { recordType: 'project', recordId: String(project.id), name: 'files' },
        { recordType: 'project', recordId: String(project.id), name: 'files' },
      ]);
    });

    it('refuses a file that is not in storage', async () => {
      const { member, project, ability, files } = await setup();
      const request = await requestFileUpload(
        ability,
        member,
        project.id,
        { filename: 'missing.pdf', filesize: 10 },
        { db, files },
      );
      if (!request.ok) {
        throw new Error('the request should have worked');
      }

      expect(
        await completeFileUpload(ability, member, project.id, { blobId: request.upload.blobId }, { db, files }),
      ).toEqual({ ok: false, errors: ["That file didn't finish uploading"] });
      expect(await db.$count(attachments)).toEqual(0);
    });

    it('refuses a file whose size is not what the upload was for', async () => {
      const context = await setup();
      const { member, project, ability, files, store } = context;
      const blobId = await uploaded(context, 'a.pdf', 500);
      const [blob] = await db.select().from(blobs).where(eq(blobs.id, blobId));
      store.upload(blob.key, { contentType: 'application/pdf', size: 900 });

      expect(await completeFileUpload(ability, member, project.id, { blobId }, { db, files })).toMatchObject({
        ok: false,
      });
      expect(await db.$count(attachments)).toEqual(0);
    });

    it('will not add the same upload twice, or one that someone else uploaded', async () => {
      const context = await setup();
      const { member, project, ability, brand, files } = context;
      const blobId = await uploaded(context, 'a.pdf', 10);
      const otherProject = await createProject(brand.id, { license: 'cc40_by' });
      const other = await createUser();
      await addMember(brand.id, other.id);
      await completeFileUpload(ability, member, project.id, { blobId }, { db, files });

      expect(await completeFileUpload(ability, member, project.id, { blobId }, { db, files })).toMatchObject({
        ok: false,
      });
      expect(await completeFileUpload(ability, member, otherProject.id, { blobId }, { db, files })).toMatchObject({
        ok: false,
      });
      const theirs = await uploaded(context, 'b.pdf', 10);
      expect(
        await completeFileUpload(
          await loadAbility(other, {}, db),
          other,
          project.id,
          { blobId: theirs },
          { db, files },
        ),
      ).toMatchObject({ ok: false });
      expect(await db.$count(attachments)).toEqual(1);
    });

    it('needs a blob id', async () => {
      const { member, project, ability, files } = await setup();

      for (const input of [{}, { blobId: 'x' }, { blobId: 1.5 }]) {
        expect(await completeFileUpload(ability, member, project.id, input, { db, files })).toEqual({
          ok: false,
          errors: ['That upload is not valid'],
        });
      }
    });

    it('is refused for a project with no license, and forbidden to outsiders', async () => {
      const unlicensed = await setup({ license: null });
      const context = await setup();
      const { member, project, files } = context;
      const outsider = await createUser();
      const blobId = await uploaded(context, 'a.pdf', 10);

      expect(
        await completeFileUpload(
          unlicensed.ability,
          unlicensed.member,
          unlicensed.project.id,
          { blobId },
          { db, files },
        ),
      ).toMatchObject({ ok: false });
      expect(
        await responseStatus(
          completeFileUpload(await loadAbility(outsider, {}, db), outsider, project.id, { blobId }, { db, files }),
        ),
      ).toEqual(403);
      expect(
        await responseStatus(completeFileUpload(buildAbility(null), member, project.id, { blobId }, { db, files })),
      ).toEqual(403);
      expect(await db.$count(attachments)).toEqual(0);
    });
  });

  describe('deleting', () => {
    async function threeFiles() {
      const context = await setup();
      const added = [];
      for (const n of [1, 2, 3]) {
        added.push(
          await attachProjectFile(context.store, context.project.id, {
            filename: `file${n}.pdf`,
            key: `uploads/${n}-x/file${n}.pdf`,
            position: n,
          }),
        );
      }
      return { ...context, added };
    }

    it('removes the file from the project and storage', async () => {
      const { added, ability, files, store } = await threeFiles();

      await deleteProjectFile(ability, added[0].attachment.id, { db, files });

      expect(await positions()).toEqual([
        ['file2.pdf', 2],
        ['file3.pdf', 3],
      ]);
      expect([...store.objects.keys()].sort()).toEqual(['uploads/2-x/file2.pdf', 'uploads/3-x/file3.pdf']);
    });

    it('is forbidden to outsiders and visitors, and 404s for a file that does not exist', async () => {
      const { added, files, store } = await threeFiles();
      const outsider = await createUser();
      const id = added[0].attachment.id;

      expect(await responseStatus(deleteProjectFile(await loadAbility(outsider, {}, db), id, { db, files }))).toEqual(
        403,
      );
      expect(await responseStatus(deleteProjectFile(buildAbility(null), id, { db, files }))).toEqual(403);
      expect(
        await responseStatus(deleteProjectFile(buildAbility({ id: 1, admin: true }), 999999, { db, files })),
      ).toEqual(404);
      expect(await db.$count(attachments)).toEqual(3);
      expect(store.objects.size).toEqual(3);
    });
  });

  describe('moving', () => {
    async function fourFiles() {
      const context = await setup();
      const added = [];
      for (const [index, name] of ['a', 'b', 'c', 'd'].entries()) {
        added.push(await attachProjectFile(context.store, context.project.id, { filename: name, position: index }));
      }
      return { ...context, added };
    }

    it('moves a file to a new place and renumbers the rest', async () => {
      const { added, ability, files } = await fourFiles();

      await moveProjectFile(ability, added[0].attachment.id, 2, { db, files });
      expect(await positions()).toEqual([
        ['b', 0],
        ['c', 1],
        ['a', 2],
        ['d', 3],
      ]);

      await moveProjectFile(ability, added[3].attachment.id, 0, { db, files });
      expect(await positions()).toEqual([
        ['d', 0],
        ['b', 1],
        ['c', 2],
        ['a', 3],
      ]);
    });

    it('does not touch the order of another project’s files', async () => {
      const { project, ability, brand, files, store, added } = await fourFiles();
      const other = await createProject(brand.id, { license: 'cc40_by' });
      const theirs = await attachProjectFile(store, other.id, { filename: 'theirs', position: 7 });

      await moveProjectFile(ability, added[3].attachment.id, 0, { db, files });

      expect((await db.select().from(attachments).where(eq(attachments.id, theirs.attachment.id)))[0].position).toEqual(
        7,
      );
      expect(project.id).not.toEqual(other.id);
    });

    it('is forbidden to outsiders, and 404s for a file that does not exist', async () => {
      const { added, files } = await fourFiles();
      const outsider = await createUser();

      expect(
        await responseStatus(
          moveProjectFile(await loadAbility(outsider, {}, db), added[0].attachment.id, 1, { db, files }),
        ),
      ).toEqual(403);
      expect(
        await responseStatus(moveProjectFile(buildAbility({ id: 1, admin: true }), 999999, 1, { db, files })),
      ).toEqual(404);
      expect(await positions()).toEqual([
        ['a', 0],
        ['b', 1],
        ['c', 2],
        ['d', 3],
      ]);
    });
  });
});
