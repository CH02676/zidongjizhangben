import { buildCategoryTree } from '../src/features/categories/tree';
import type { Category } from '../src/db/types';

function cat(id: string, parentId: string | null, sortOrder: number): Category {
  return {
    id, name: id, kind: 'expense', parentId, icon: '🍜', color: '#000000', sortOrder,
    archived: false, isSystem: false, createdAt: '2026-12-25T00:00:00', updatedAt: '2026-12-25T00:00:00',
  };
}

describe('buildCategoryTree', () => {
  it('按 sortOrder 组装两级分类树', () => {
    const tree = buildCategoryTree([cat('child2', 'food', 2), cat('drink', null, 2), cat('child1', 'food', 1), cat('food', null, 1)]);
    expect(tree.map((n) => n.id)).toEqual(['food', 'drink']);
    expect(tree[0].children.map((c) => c.id)).toEqual(['child1', 'child2']);
    expect(tree[1].children).toEqual([]);
  });
});
