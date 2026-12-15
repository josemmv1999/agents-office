import { describe, expect, it } from 'vitest';
import { truncatePlateName } from './desk';

describe('truncatePlateName', () => {
  it('keeps a short name unchanged', () => {
    expect(truncatePlateName('revisor')).toBe('revisor');
  });

  it('keeps a name of exactly ten characters unchanged', () => {
    expect(truncatePlateName('abcdefghij')).toBe('abcdefghij');
  });

  it('cuts a name of eleven characters with an ellipsis', () => {
    expect(truncatePlateName('abcdefghijk')).toBe('abcdefghi…');
  });

  it('cuts a long name with an ellipsis', () => {
    expect(truncatePlateName('frontend-reviewer')).toBe('frontend-…');
  });
});
