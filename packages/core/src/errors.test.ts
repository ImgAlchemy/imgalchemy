import { describe, expect, it } from 'vitest';

import { ImgAlchemyError, isImgAlchemyError, toErrorData } from './errors.ts';

describe('isImgAlchemyError', () => {
  it('recognizes the errors of another copy of the package', () => {
    const other = Object.assign(new Error('x'), { name: 'ImgAlchemyError', code: 'NO_PREVIEW' });
    expect(isImgAlchemyError(other)).toBe(true);
    expect(isImgAlchemyError(other, 'NO_PREVIEW')).toBe(true);
    expect(isImgAlchemyError(other, 'INTERNAL')).toBe(false);
  });

  it('refuses the rest', () => {
    const others = [null, 'x', new Error('x'), { name: 'ImgAlchemyError', code: 'NOPE' }];
    for (const value of others) expect(isImgAlchemyError(value)).toBe(false);
  });
});

describe('toErrorData', () => {
  it('keeps the code, and makes the unexpected INTERNAL', () => {
    expect(toErrorData(new ImgAlchemyError('COLOR_MODE', 'Lab.'))).toEqual({
      code: 'COLOR_MODE',
      message: 'Lab.',
    });
    expect(toErrorData(new TypeError('oops'))).toEqual({ code: 'INTERNAL', message: 'oops' });
  });
});
