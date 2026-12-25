import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DbProvider } from '../src/db/DbProvider';
import CategoryEditScreen from '../src/app/category-edit';
import * as categoriesRepo from '../src/db/repositories/categories';
import {
  createCategory, getCategory, listCategories, setCategoryArchived,
} from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

const mockBack = jest.fn();
let mockParams: { id?: string | string[]; kind?: string | string[] } = {};
let mockScreenOptions: { title?: string } | undefined;

jest.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options?: { title?: string } }) => {
      mockScreenOptions = options;
      return null;
    },
  },
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

describe('分类编辑页', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockParams = {};
    mockScreenOptions = undefined;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('新建支出分类：填写名称后保存并返回', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(mockScreenOptions?.title).toBe('新增分类');
    expect(screen.getByText(/分类类型：支出/)).toBeTruthy();
    expect(screen.queryByLabelText('隐藏分类')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('例如：咖啡'), '咖啡');
    await fireEvent.press(screen.getByLabelText('保存分类'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listCategories(db, 'expense')).toEqual([
      expect.objectContaining({ name: '咖啡', kind: 'expense', parentId: null, icon: '📦', color: '#6B7280' }),
    ]);
  });

  it('新建子分类：选择上级分类后保存', async () => {
    const { db } = await createTestDb();
    const parent = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜' });

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.getByRole('button', { name: '无（一级分类）', selected: true })).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('例如：咖啡'), '午餐');
    await fireEvent.press(screen.getByRole('button', { name: /餐饮/ }));
    expect(screen.getByRole('button', { name: /餐饮/, selected: true })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('保存分类'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    const created = listCategories(db, 'expense').find((c) => c.name === '午餐');
    expect(created?.parentId).toBe(parent.id);
  });

  it('kind 查询参数预选类型（含数组形式），非法值回退为支出', async () => {
    const { db } = await createTestDb();
    mockParams = { kind: ['income'] };

    const first = await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.getByText(/分类类型：收入/)).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('例如：咖啡'), '工资');
    await fireEvent.press(screen.getByLabelText('保存分类'));
    expect(listCategories(db, 'income')).toEqual([expect.objectContaining({ name: '工资', kind: 'income' })]);
    await first.unmount();

    const { db: db2 } = await createTestDb();
    mockParams = { kind: 'transfer' };
    await render(
      <DbProvider db={db2}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.getByText(/分类类型：支出/)).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText('例如：咖啡'), '买菜');
    await fireEvent.press(screen.getByLabelText('保存分类'));
    expect(listCategories(db2, 'expense')).toEqual([expect.objectContaining({ name: '买菜', kind: 'expense' })]);
  });

  it('名称为空时提示「请输入分类名称」且不保存，修改名称后清除错误', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('保存分类'));
    expect(screen.getByText('请输入分类名称')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(listCategories(db)).toHaveLength(0);

    await fireEvent.changeText(screen.getByPlaceholderText('例如：咖啡'), '咖啡');
    expect(screen.queryByText('请输入分类名称')).toBeNull();
  });

  it('保存按钮防重入：连续两次点击只创建一个分类', async () => {
    const { db } = await createTestDb();

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    await fireEvent.changeText(screen.getByPlaceholderText('例如：咖啡'), '咖啡');
    const saveButton = screen.getByLabelText('保存分类');
    await fireEvent.press(saveButton);
    await fireEvent.press(saveButton);

    expect(listCategories(db)).toHaveLength(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('编辑模式预填名称、图标与颜色，可改名并更换图标/颜色后保存', async () => {
    const { db } = await createTestDb();
    const category = createCategory(db, { name: '餐饮', kind: 'expense', icon: '🍜', color: '#E5484D' });
    mockParams = { id: category.id };

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(mockScreenOptions?.title).toBe('编辑分类');
    expect(screen.getByDisplayValue('餐饮')).toBeTruthy();
    expect(screen.getByLabelText('隐藏分类')).toBeTruthy();
    expect(screen.getByRole('button', { name: '🍜', selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '颜色 #E5484D', selected: true })).toBeTruthy();

    await fireEvent.changeText(screen.getByDisplayValue('餐饮'), '饮食');
    await fireEvent.press(screen.getByRole('button', { name: '🍔' }));
    await fireEvent.press(screen.getByRole('button', { name: '颜色 #30A46C' }));
    expect(screen.getByRole('button', { name: '🍔', selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '颜色 #30A46C', selected: true })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('保存分类'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getCategory(db, category.id)).toMatchObject({ name: '饮食', kind: 'expense', icon: '🍔', color: '#30A46C' });
  });

  it('id 为数组形式时也能进入编辑模式', async () => {
    const { db } = await createTestDb();
    const category = createCategory(db, { name: '交通', kind: 'expense' });
    mockParams = { id: [category.id] };

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.getByDisplayValue('交通')).toBeTruthy();
    expect(mockScreenOptions?.title).toBe('编辑分类');
  });

  it('id 对应的分类不存在时显示错误状态而不是进入新建模式', async () => {
    const { db } = await createTestDb();
    mockParams = { id: 'missing-category' };

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.getByText('分类不存在')).toBeTruthy();
    expect(screen.queryByLabelText('保存分类')).toBeNull();
    expect(mockScreenOptions?.title).toBe('编辑分类');
  });

  it('已有子分类的分类不显示上级选择并提示，保存时保持为一级分类', async () => {
    const { db } = await createTestDb();
    const parent = createCategory(db, { name: '餐饮', kind: 'expense' });
    createCategory(db, { name: '早餐', kind: 'expense', parentId: parent.id });
    mockParams = { id: parent.id };

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.queryByText('上级分类（可选）')).toBeNull();
    expect(screen.getByText('该分类下已有子分类，不能改为二级分类')).toBeTruthy();

    await fireEvent.changeText(screen.getByDisplayValue('餐饮'), '饮食');
    await fireEvent.press(screen.getByLabelText('保存分类'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getCategory(db, parent.id)).toMatchObject({ name: '饮食', parentId: null });
  });

  it('编辑模式确认隐藏后分类标记为隐藏并返回', async () => {
    const { db } = await createTestDb();
    const category = createCategory(db, { name: '咖啡', kind: 'expense' });
    mockParams = { id: category.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      const destructive = buttons?.find((b) => b.style === 'destructive');
      destructive?.onPress?.();
    });

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('隐藏分类'));

    expect(alertSpy).toHaveBeenCalledWith('隐藏分类？', expect.any(String), expect.any(Array));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getCategory(db, category.id)?.archived).toBe(true);
  });

  it('已隐藏分类显示「恢复分类」按钮，确认后恢复并返回', async () => {
    const { db } = await createTestDb();
    const category = createCategory(db, { name: '咖啡', kind: 'expense' });
    setCategoryArchived(db, category.id, true);
    mockParams = { id: category.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      const confirm = buttons?.find((b) => b.style !== 'cancel');
      confirm?.onPress?.();
    });

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.queryByLabelText('隐藏分类')).toBeNull();
    await fireEvent.press(screen.getByLabelText('恢复分类'));

    expect(alertSpy).toHaveBeenCalledWith('恢复分类？', expect.any(String), expect.any(Array));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getCategory(db, category.id)?.archived).toBe(false);
  });

  it('隐藏确认回调被重复触发时只执行一次且不报错', async () => {
    const { db } = await createTestDb();
    const category = createCategory(db, { name: '咖啡', kind: 'expense' });
    mockParams = { id: category.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      const confirm = buttons?.find((b) => b.style !== 'cancel');
      confirm?.onPress?.();
      confirm?.onPress?.();
    });

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('隐藏分类'));

    expect(alertSpy).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getCategory(db, category.id)?.archived).toBe(true);
  });

  it('保存写入失败时显示错误并允许重试', async () => {
    const { db } = await createTestDb();
    const createSpy = jest.spyOn(categoriesRepo, 'createCategory').mockImplementation(() => {
      throw new Error('写入失败');
    });

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    await fireEvent.changeText(screen.getByPlaceholderText('例如：咖啡'), '咖啡');
    await fireEvent.press(screen.getByLabelText('保存分类'));
    expect(screen.getByText('写入失败')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(listCategories(db)).toHaveLength(0);

    createSpy.mockRestore();
    await fireEvent.press(screen.getByLabelText('保存分类'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(listCategories(db)).toHaveLength(1);
  });

  it('隐藏失败时显示错误、保留分类状态并允许重试', async () => {
    const { db } = await createTestDb();
    const category = createCategory(db, { name: '咖啡', kind: 'expense' });
    mockParams = { id: category.id };
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    const archiveSpy = jest.spyOn(categoriesRepo, 'setCategoryArchived').mockImplementation(() => {
      throw new Error('隐藏失败啦');
    });

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    await fireEvent.press(screen.getByLabelText('隐藏分类'));
    expect(screen.getByText('隐藏失败啦')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(getCategory(db, category.id)?.archived).toBe(false);

    archiveSpy.mockRestore();
    await fireEvent.press(screen.getByLabelText('隐藏分类'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(getCategory(db, category.id)?.archived).toBe(true);
    alertSpy.mockRestore();
  });

  it('上级分类选项带无障碍选中状态，当前已隐藏上级保留可选', async () => {
    const { db } = await createTestDb();
    const parent = createCategory(db, { name: '餐饮', kind: 'expense' });
    const child = createCategory(db, { name: '午餐', kind: 'expense', parentId: parent.id });
    mockParams = { id: child.id };

    await render(
      <DbProvider db={db}>
        <CategoryEditScreen />
      </DbProvider>,
    );

    expect(screen.getByRole('button', { name: /餐饮/, selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '无（一级分类）', selected: false })).toBeTruthy();
  });
});
