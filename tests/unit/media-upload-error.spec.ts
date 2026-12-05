import { describe, expect, it } from 'vitest';
import { isStorageIoError } from '../../apps/api/src/routes/media.routes.js';

describe('media upload storage I/O error classification', () => {
  it('returns true for filesystem errno codes such as EACCES, ENOSPC, EROFS, and EPERM', () => {
    for (const code of ['EACCES', 'ENOSPC', 'EROFS', 'EPERM']) {
      const err = Object.assign(new Error(`${code}: storage failure`), { code });
      expect(isStorageIoError(err)).toBe(true);
    }
  });

  it('returns false for image validation errors and non-error values', () => {
    expect(
      isStorageIoError(new Error('Input buffer contains unsupported image format'))
    ).toBe(false);
    expect(
      isStorageIoError(
        new Error('Resolusi gambar melebihi batas maksimal 25 megapiksel')
      )
    ).toBe(false);
    expect(isStorageIoError(null)).toBe(false);
    expect(isStorageIoError('EACCES')).toBe(false);
  });
});
