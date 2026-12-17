// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { keyFromFilepath } from '~/.server/lib/legacyFilepath';

describe('keyFromFilepath', () => {
  it.each([
    ['uploads/123-abc/file.pdf', 'uploads/123-abc/file.pdf'],
    ['/larp-library-production/uploads/123-abc/file.pdf', 'uploads/123-abc/file.pdf'],
    ['uploads/123-abc/My%20File.pdf', 'uploads/123-abc/My File.pdf'],
    ['/larp-library-production/uploads/123-abc/My%20File.pdf', 'uploads/123-abc/My File.pdf'],
  ])('turns %j into %j', (filepath, key) => {
    expect(keyFromFilepath(filepath)).toEqual(key);
  });
});
