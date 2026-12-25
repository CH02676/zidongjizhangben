import { validateCategoryDraft } from '../src/features/categories/validation';

describe('validateCategoryDraft', () => {
  it('合法名称通过', () => {
    expect(validateCategoryDraft({ name: ' 餐饮 ', kind: 'expense', parentId: null })).toEqual({});
  });

  it('空名称或超长报错', () => {
    expect(validateCategoryDraft({ name: '  ', kind: 'expense', parentId: null }).name).toBeTruthy();
    expect(validateCategoryDraft({ name: '一'.repeat(21), kind: 'expense', parentId: null }).name).toBeTruthy();
  });
});
