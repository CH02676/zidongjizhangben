import type { CategoryKind } from '../../db/types';

export interface CategoryDraft {
  name: string;
  kind: CategoryKind;
  parentId: string | null;
}

export type CategoryFieldErrors = Partial<Record<'name' | 'parentId', string>>;

export function validateCategoryDraft(draft: CategoryDraft): CategoryFieldErrors {
  const errors: CategoryFieldErrors = {};
  const name = draft.name.trim();
  if (!name) errors.name = '请输入分类名称';
  else if (name.length > 20) errors.name = '名称不能超过 20 个字';
  return errors;
}
