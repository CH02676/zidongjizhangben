import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import CategoriesScreen from '../src/app/categories';
import { createCategory, setCategoryArchived } from '../src/db/repositories/categories';
import { useLedgerStore } from '../src/stores/ledger';
import { createTestDb } from './helpers/testDb';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, navigate: mockPush, back: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('分类管理页', () => {
  beforeEach(() => {
    mockPush.mockClear();
  });

  it('默认展示支出分类树（含子分类），不显示收入分类', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    createCategory(db, { name: '早餐', kind: 'expense', parentId: food.id });
    createCategory(db, { name: '工资', kind: 'income' });

    await render(
      <DbProvider db={db}>
        <CategoriesScreen />
      </DbProvider>,
    );

    expect(screen.getByText('餐饮')).toBeTruthy();
    expect(screen.getByText('早餐')).toBeTruthy();
    expect(screen.queryByText('工资')).toBeNull();
  });

  it('切换到收入后展示收入分类并隐藏支出分类', async () => {
    const { db } = await createTestDb();
    createCategory(db, { name: '餐饮', kind: 'expense' });
    createCategory(db, { name: '工资', kind: 'income' });

    await render(
      <DbProvider db={db}>
        <CategoriesScreen />
      </DbProvider>,
    );

    expect(screen.getByRole('button', { name: '支出', selected: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '收入' }));
    expect(screen.getByRole('button', { name: '收入', selected: true })).toBeTruthy();
    expect(screen.getByText('工资')).toBeTruthy();
    expect(screen.queryByText('餐饮')).toBeNull();
  });

  it('已隐藏的分类（含父分类与子分类）带「已隐藏」标签', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const breakfast = createCategory(db, { name: '早餐', kind: 'expense', parentId: food.id });
    const coffee = createCategory(db, { name: '咖啡', kind: 'expense' });
    setCategoryArchived(db, breakfast.id, true);
    setCategoryArchived(db, coffee.id, true);

    await render(
      <DbProvider db={db}>
        <CategoriesScreen />
      </DbProvider>,
    );

    expect(screen.getByText('餐饮')).toBeTruthy();
    expect(screen.getByText('早餐')).toBeTruthy();
    expect(screen.getByText('咖啡')).toBeTruthy();
    expect(screen.getAllByText('已隐藏')).toHaveLength(2);
    expect(screen.getByLabelText('早餐（已隐藏）')).toBeTruthy();
    expect(screen.getByLabelText('咖啡（已隐藏）')).toBeTruthy();
  });

  it('点击新增按钮携带当前类型跳转，点击分类行跳转到编辑页', async () => {
    const { db } = await createTestDb();
    const food = createCategory(db, { name: '餐饮', kind: 'expense' });
    const breakfast = createCategory(db, { name: '早餐', kind: 'expense', parentId: food.id });

    await render(
      <DbProvider db={db}>
        <CategoriesScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('新增分类'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/category-edit', params: { kind: 'expense' } });

    await fireEvent.press(screen.getByText('餐饮'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/category-edit', params: { id: food.id } });

    await fireEvent.press(screen.getByText('早餐'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/category-edit', params: { id: breakfast.id } });

    await fireEvent.press(screen.getByRole('button', { name: '收入' }));
    await fireEvent.press(screen.getByLabelText('新增分类'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/category-edit', params: { kind: 'income' } });
  });

  it('无分类时显示空态', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <CategoriesScreen />
      </DbProvider>,
    );

    expect(screen.getByText('还没有支出分类')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: '收入' }));
    expect(screen.getByText('还没有收入分类')).toBeTruthy();
  });

  it('revision 变化后刷新分类列表（新增与隐藏立即生效）', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <CategoriesScreen />
      </DbProvider>,
    );

    expect(screen.queryByText('新分类')).toBeNull();

    const created = createCategory(db, { name: '新分类', kind: 'expense' });
    await act(() => {
      useLedgerStore.getState().bumpRevision();
    });
    expect(screen.getByText('新分类')).toBeTruthy();

    setCategoryArchived(db, created.id, true);
    await act(() => {
      useLedgerStore.getState().bumpRevision();
    });
    expect(screen.getByText('已隐藏')).toBeTruthy();
  });
});
