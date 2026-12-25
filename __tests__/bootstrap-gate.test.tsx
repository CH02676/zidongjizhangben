import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import migrations from '../drizzle/migrations';
import { BootstrapGate } from '../src/db/BootstrapGate';
import { createTestDb } from './helpers/testDb';

describe('BootstrapGate 启动门禁', () => {
  it('迁移与种子成功后渲染子节点', async () => {
    const { db } = await createTestDb();
    const seed = jest.fn(() => true);

    await render(
      <BootstrapGate db={db} migrations={migrations} seed={seed}>
        <Text>已就绪</Text>
      </BootstrapGate>,
    );

    expect(await screen.findByText('已就绪')).toBeTruthy();
    expect(seed).toHaveBeenCalledTimes(1);
  });

  it('种子失败时显示错误与重试按钮，重试成功后进入应用', async () => {
    const { db } = await createTestDb();
    let failing = true;
    const seed = jest.fn(() => {
      if (failing) throw new Error('种子失败');
      return true;
    });

    await render(
      <BootstrapGate db={db} migrations={migrations} seed={seed}>
        <Text>已就绪</Text>
      </BootstrapGate>,
    );

    expect(await screen.findByText('数据库初始化失败：种子失败')).toBeTruthy();
    expect(screen.queryByText('已就绪')).toBeNull();
    expect(seed).toHaveBeenCalledTimes(1);

    failing = false;
    await fireEvent.press(screen.getByRole('button', { name: '重试' }));

    expect(await screen.findByText('已就绪')).toBeTruthy();
    expect(seed).toHaveBeenCalledTimes(2);
  });

  it('迁移失败时显示错误与重试按钮', async () => {
    const { db } = await createTestDb();
    const brokenMigrations = {
      journal: { entries: [{ idx: 0, when: 9_999_999_999_999, tag: 'broken', breakpoints: true }] },
      migrations: { m0000: 'not valid sql' },
    };
    const seed = jest.fn(() => true);

    await render(
      <BootstrapGate db={db} migrations={brokenMigrations} seed={seed}>
        <Text>已就绪</Text>
      </BootstrapGate>,
    );

    expect(await screen.findByText(/数据库初始化失败：/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
    expect(screen.queryByText('已就绪')).toBeNull();
    expect(seed).not.toHaveBeenCalled();
  });
});
