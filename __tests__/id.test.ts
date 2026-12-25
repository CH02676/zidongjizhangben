import { newId } from '../src/lib/id';

describe('newId', () => {
  it('格式为 base36 时间 + 短横线 + 8 位 base36 随机串', () => {
    expect(newId()).toMatch(/^[a-z0-9]+-[a-z0-9]{8}$/);
  });

  it('连续生成 1000 个不重复', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newId()));
    expect(ids.size).toBe(1000);
  });
});
