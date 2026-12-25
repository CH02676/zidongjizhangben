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

  it('有子分类的分类不能改为二级分类，也不能把自己设为上级', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createCategory(db, { name: '午餐', kind: 'expense', parentId: food.id });
    const other = createCategory(db, { name: '其他', kind: 'expense' });
    expect(() => updateCategory(db, food.id, { name: '餐饮', kind: 'expense', parentId: other.id })).toThrow('有子分类的分类不能改为二级分类');
    expect(() => updateCategory(db, other.id, { name: '其他', kind: 'expense', parentId: other.id })).toThrow('不能选择自己作为上级分类');
  });
});
