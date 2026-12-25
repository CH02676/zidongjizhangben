import {
  createCategory, getCategory, listCategories, setCategoryArchived, updateCategory,
} from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

describe('categories 仓库', () => {
  it('创建一级与二级分类并校验上级', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#F76808' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    expect(lunch.parentId).toBe(food.id);
    expect(() => createCategory(db, { name: '错误跨类', kind: 'income', parentId: food.id })).toThrow('上级分类的类型必须相同');
    expect(() => createCategory(db, { name: '三级', kind: 'expense', parentId: lunch.id })).toThrow('只能选择一级分类作为上级');
    expect(() => createCategory(db, { name: '', kind: 'expense' })).toThrow('请输入分类名称');
    expect(() => createCategory(db, { name: '无上级', kind: 'expense', parentId: 'missing' })).toThrow('上级分类不存在');
  });

  it('创建时运行时校验类型，空字符串上级归一化为 null', async () => {
    const { db } = await createTestDb();
    expect(() => createCategory(db, { name: '坏类型', kind: 'transfer' as never })).toThrow('分类类型不正确');
    const top = createCategory(db, { name: '空上级', kind: 'expense', parentId: '' });
    expect(top.parentId).toBeNull();
  });

  it('创建与编辑时拒绝已隐藏的上级，但保留当前已隐藏上级', async () => {
    const { db } = await createTestDb();
    const hiddenParent = createCategory(db, { name: '隐藏上级', kind: 'expense' });
    const otherParent = createCategory(db, { name: '正常上级', kind: 'expense' });
    setCategoryArchived(db, hiddenParent.id, true);
    expect(() => createCategory(db, { name: '子类', kind: 'expense', parentId: hiddenParent.id })).toThrow('上级分类已隐藏');

    const child = createCategory(db, { name: '子类', kind: 'expense', parentId: otherParent.id });
    setCategoryArchived(db, otherParent.id, true);
    // 当前上级已隐藏：保持原上级（省略或显式传入）仍可保存
    expect(() => updateCategory(db, child.id, { name: '子类改名', kind: 'expense' })).not.toThrow();
    expect(getCategory(db, child.id)).toMatchObject({ name: '子类改名', parentId: otherParent.id });
    expect(() => updateCategory(db, child.id, { name: '子类', kind: 'expense', parentId: otherParent.id })).not.toThrow();
    // 不能新选另一个已隐藏的上级
    expect(() => updateCategory(db, child.id, { name: '子类', kind: 'expense', parentId: hiddenParent.id })).toThrow('上级分类已隐藏');
  });

  it('更新、归档与按类型过滤', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const salary = createCategory(db, { name: '工资', kind: 'income' });
    updateCategory(db, food.id, { name: '吃饭', kind: 'expense' });
    expect(getCategory(db, food.id)?.name).toBe('吃饭');
    setCategoryArchived(db, salary.id, true);
    expect(getCategory(db, salary.id)?.archived).toBe(true);
    expect(listCategories(db, 'expense').map((c) => c.id)).toEqual([food.id]);
    expect(listCategories(db, 'income')).toHaveLength(1);
  });

  it('更新时运行时校验类型', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    expect(() => updateCategory(db, food.id, { name: '餐饮', kind: 'transfer' as never })).toThrow('分类类型不正确');
  });

  it('updateCategory 省略 parentId 保持原上级；null 或空字符串清空为一级分类', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const lunch = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    const dinner = createCategory(db, { name: '晚餐', kind: 'expense', parentId: food.id });

    updateCategory(db, lunch.id, { name: '午餐改名', kind: 'expense' });
    expect(getCategory(db, lunch.id)).toMatchObject({ name: '午餐改名', parentId: food.id });

    updateCategory(db, lunch.id, { name: '午餐改名', kind: 'expense', parentId: null });
    expect(getCategory(db, lunch.id)?.parentId).toBeNull();

    updateCategory(db, dinner.id, { name: '晚餐', kind: 'expense', parentId: '' });
    expect(getCategory(db, dinner.id)?.parentId).toBeNull();
  });

  it('更换上级时按新上级下的最大 sortOrder + 1 重新计算排序号', async () => {
    const { db } = await createTestDb();
    const parentA = createCategory(db, { name: 'A', kind: 'expense' });
    const parentB = createCategory(db, { name: 'B', kind: 'expense' });
    const childA = createCategory(db, { name: 'A1', kind: 'expense', parentId: parentA.id });
    const childB1 = createCategory(db, { name: 'B1', kind: 'expense', parentId: parentB.id });
    const childB2 = createCategory(db, { name: 'B2', kind: 'expense', parentId: parentB.id });
    expect(childB1.sortOrder).toBe(1);
    expect(childB2.sortOrder).toBe(2);

    updateCategory(db, childA.id, { name: 'A1', kind: 'expense', parentId: parentB.id });
    expect(getCategory(db, childA.id)).toMatchObject({ parentId: parentB.id, sortOrder: 3 });

    updateCategory(db, childB2.id, { name: 'B2', kind: 'expense', parentId: null });
    // 一级分类现有 A(1)、B(2)，移动后排序号为 3
    expect(getCategory(db, childB2.id)).toMatchObject({ parentId: null, sortOrder: 3 });
  });

  it('有子分类的分类不能改为二级分类，也不能把自己设为上级', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    const other = createCategory(db, { name: '其他', kind: 'expense' });
    expect(() => updateCategory(db, food.id, { name: '餐饮', kind: 'expense', parentId: other.id })).toThrow('有子分类的分类不能改为二级分类');
    expect(() => updateCategory(db, other.id, { name: '其他', kind: 'expense', parentId: other.id })).toThrow('不能选择自己作为上级分类');
  });

  it('有子分类的分类不能修改类型，无子分类时可修改类型', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const child = createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    expect(() => updateCategory(db, food.id, { name: '餐饮', kind: 'income' })).toThrow('有子分类的分类不能修改类型');
    expect(getCategory(db, food.id)?.kind).toBe('expense');

    expect(() => updateCategory(db, child.id, { name: '午餐', kind: 'income', parentId: null })).not.toThrow();
    expect(getCategory(db, child.id)).toMatchObject({ kind: 'income', parentId: null });
  });
});
