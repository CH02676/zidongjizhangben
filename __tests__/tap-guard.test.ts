import { createTapGuard } from '../src/lib/tapGuard';

describe('createTapGuard', () => {
  it('同一个 key 在间隔内只放行第一次点击，超时后再次放行', () => {
    let now = 1000;
    const allow = createTapGuard(600, () => now);
    expect(allow('a')).toBe(true);
    now = 1100;
    expect(allow('a')).toBe(false);
    now = 1599;
    expect(allow('a')).toBe(false);
    now = 1600;
    expect(allow('a')).toBe(true);
  });

  it('key 不同时互不影响', () => {
    let now = 0;
    const allow = createTapGuard(600, () => now);
    expect(allow('a')).toBe(true);
    expect(allow('b')).toBe(true);
    expect(allow('a')).toBe(false);
    expect(allow('b')).toBe(false);
  });

  it('不同实例互不影响', () => {
    let now = 0;
    const a = createTapGuard(600, () => now);
    const b = createTapGuard(600, () => now);
    expect(a()).toBe(true);
    expect(b()).toBe(true);
    expect(a()).toBe(false);
  });
});
