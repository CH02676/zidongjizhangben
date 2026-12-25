import {
  deleteAutoImportRule, getAutoImportRule, incrementAutoImportRuleHit, listAutoImportRules,
  updateAutoImportRule, upsertAutoImportRule,
} from '../src/db/repositories/autoImportRules';
import { createAccount } from '../src/db/repositories/accounts';
import { createCategory } from '../src/db/repositories/categories';
import { createTestDb } from './helpers/testDb';

async function setup() {
  const { db } = await createTestDb();
  const wechat = createAccount(db, { name: '微信零钱', type: 'wechat', initialBalance: 0 });
  const food = createCategory(db, { name: '餐饮', kind: 'expense' });
  return { db, wechat, food };
}

describe('autoImportRules 仓库', () => {
  it('upsert 新建规则 hitCount=1，同商户再次 upsert 累加 hitCount 并更新目标', async () => {
    const { db, wechat, food } = await setup();
    const first = upsertAutoImportRule(db, {
      source: 'wechat', matchType: 'merchant', matchValue: ' 美团 ', categoryId: food.id, accountId: wechat.id, ignore: false,
    });
    expect(first).toMatchObject({ matchValue: '美团', hitCount: 1, ignore: false, categoryId: food.id, accountId: wechat.id });

    const second = upsertAutoImportRule(db, {
      source: 'wechat', matchType: 'merchant', matchValue: '美团', categoryId: null, accountId: null, ignore: false,
    });
    expect(second.id).toBe(first.id);
    expect(second.hitCount).toBe(2);
    expect(second.categoryId).toBeNull();
    expect(listAutoImportRules(db)).toHaveLength(1);
  });

  it('ignore 规则清空分类与账户', async () => {
    const { db, wechat, food } = await setup();
    const rule = upsertAutoImportRule(db, {
      source: 'sms', matchType: 'merchant', matchValue: '广告', categoryId: food.id, accountId: wechat.id, ignore: true,
    });
    expect(rule).toMatchObject({ ignore: true, categoryId: null, accountId: null });
  });

  it('校验匹配值、分类、账户与来源', async () => {
    const { db, wechat, food } = await setup();
    expect(() => upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: '  ', categoryId: null, accountId: null, ignore: false })).toThrow('匹配内容不能为空');
    expect(() => upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'a', categoryId: 'missing', accountId: null, ignore: false })).toThrow('分类不存在');
    expect(() => upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'a', categoryId: food.id, accountId: 'missing', ignore: false })).toThrow('账户不存在');
    expect(() => upsertAutoImportRule(db, { source: 'bad' as never, matchType: 'merchant', matchValue: 'a', categoryId: null, accountId: null, ignore: false })).toThrow('来源不正确');
  });

  it('list 按命中次数降序；incrementHit、update、delete', async () => {
    const { db, wechat, food } = await setup();
    const a = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'A', categoryId: food.id, accountId: wechat.id, ignore: false });
    const b = upsertAutoImportRule(db, { source: 'wechat', matchType: 'merchant', matchValue: 'B', categoryId: food.id, accountId: wechat.id, ignore: false });
    incrementAutoImportRuleHit(db, b.id);
    incrementAutoImportRuleHit(db, b.id);
    expect(listAutoImportRules(db).map((r) => r.matchValue)).toEqual(['B', 'A']);
    expect(getAutoImportRule(db, b.id)?.hitCount).toBe(3);

    updateAutoImportRule(db, a.id, { categoryId: null, accountId: null, ignore: true });
    expect(getAutoImportRule(db, a.id)).toMatchObject({ ignore: true, categoryId: null, accountId: null });
    expect(() => incrementAutoImportRuleHit(db, 'missing')).toThrow('规则不存在');
    expect(() => updateAutoImportRule(db, 'missing', { categoryId: null, accountId: null, ignore: true })).toThrow('规则不存在');

    deleteAutoImportRule(db, b.id);
    expect(getAutoImportRule(db, b.id)).toBeNull();
    expect(() => deleteAutoImportRule(db, b.id)).toThrow('规则不存在');
  });
});
