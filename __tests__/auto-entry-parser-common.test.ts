import {
  buildCandidate, buildCandidateFromText, classifyDirection, cleanMerchant, detectSelfTransfer,
  extractAmountToCents, extractByPatterns, extractExternalId, normalizeText, toDedupeType,
} from '../src/features/auto-entry/parsers/common';

describe('解析器公共工具', () => {
  it('normalizeText 压缩空白与不换行空格', () => {
    expect(normalizeText(' 已支付\u00a0¥12.00\n\n  ')).toBe('已支付 ¥12.00');
  });

  it('extractAmountToCents 支持 ¥ / ￥ / 元 / 千分位 / 一位小数', () => {
    expect(extractAmountToCents('已支付¥12.50')).toBe(1250);
    expect(extractAmountToCents('付款成功 ￥1,234.56')).toBe(123456);
    expect(extractAmountToCents('支出人民币12.00元')).toBe(1200);
    expect(extractAmountToCents('收款12.5元')).toBe(1250);
    expect(extractAmountToCents('优惠0.01元')).toBe(1);
    expect(extractAmountToCents('RMB 88')).toBe(8800);
  });

  it('extractAmountToCents 无金额或非法金额返回 null', () => {
    expect(extractAmountToCents('您尾号1234的储蓄卡支出')).toBeNull();
    expect(extractAmountToCents('金额 12:30')).toBeNull();
    expect(extractAmountToCents('¥0.00')).toBeNull();
    expect(extractAmountToCents('¥12.345')).toBeNull();
    expect(extractAmountToCents('')).toBeNull();
  });

  it('extractExternalId 提取常见单号', () => {
    expect(extractExternalId('向美团付款¥35.00，交易单号 4200001234567890')).toBe('4200001234567890');
    expect(extractExternalId('订单号：2026122512345678')).toBe('2026122512345678');
    expect(extractExternalId('交易号 A1B2C3D4E5')).toBe('A1B2C3D4E5');
    expect(extractExternalId('流水号:123456')).toBe('123456');
    expect(extractExternalId('没有单号')).toBeNull();
    expect(extractExternalId('单号：12')).toBeNull();
  });

  it('classifyDirection 优先顺序：待收款 → 退回 → 收入 → 支出', () => {
    expect(classifyDirection('请收款¥50.00')).toBe('pending');
    expect(classifyDirection('待收款 ¥50.00')).toBe('pending');
    expect(classifyDirection('已退回¥100.00')).toBe('refund');
    expect(classifyDirection('退款成功¥19.90已退回余额')).toBe('refund');
    expect(classifyDirection('收款到账¥50.00')).toBe('income');
    expect(classifyDirection('已收款¥30.00')).toBe('income');
    expect(classifyDirection('张三已收钱¥100.00')).toBe('income');
    expect(classifyDirection('您尾号1234账户收入人民币500.00元')).toBe('income');
    expect(classifyDirection('个人收款码到账¥0.01')).toBe('income');
    expect(classifyDirection('已支付¥12.50')).toBe('expense');
    expect(classifyDirection('付款成功¥18.00')).toBe('expense');
    expect(classifyDirection('转账成功¥100.00')).toBe('expense');
    expect(classifyDirection('信用卡还款成功¥500.00')).toBe('expense');
    expect(classifyDirection('交易状态 支付成功，对方已收款')).toBe('expense');
    expect(classifyDirection('今天天气不错')).toBe('unknown');
  });

  it('转账/收款/红包/退款方向细分', () => {
    expect(classifyDirection('张三向你转账¥10.00')).toBe('income');
    expect(classifyDirection('你收到张三的转账¥10.00')).toBe('income');
    expect(classifyDirection('你领取了张三的红包¥0.01')).toBe('income');
    expect(classifyDirection('红包已存入零钱0.01元')).toBe('income');
    expect(classifyDirection('你发了一个红包¥0.01')).toBe('expense');
    expect(classifyDirection('红包已发出¥0.01')).toBe('expense');
    expect(classifyDirection('微信转账 ¥1.00 待对方确认收款，超时未领取将退回')).toBe('expense');
    expect(classifyDirection('微信转账 ¥1.00 对方已收款')).toBe('expense');
    expect(classifyDirection('你转账给张三的¥100.00已退还')).toBe('refund');
    expect(classifyDirection('你发出的红包未被领取，¥0.01已退回零钱')).toBe('refund');
    // 未领取红包详情页的「将是退款」提示不能提前按退款
    expect(classifyDirection('Ttkl的红包 恭喜发财，大吉大利 0.01元 未领取 将于24小时后发起退款')).toBe('expense');
    expect(classifyDirection('0.01元 未领取 将于24小时后发起退款')).toBe('expense');
    expect(classifyDirection('Ttkl的红包 0.01元 24小时后未领取将退回')).toBe('expense');
    expect(classifyDirection('Ttkl的红包 0.01元 未领取 已发起退款')).toBe('refund');
    // 详情页文本混入旧转账退款卡片（如多窗口拼接）时，当前发出红包状态优先按支出
    expect(classifyDirection('Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 等待对方领取 转账 ¥0.01 已被退还')).toBe('expense');
    expect(classifyDirection('Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 已被领完 转账 ¥0.01 已退还')).toBe('expense');
  });

  it('extractByPatterns 与 cleanMerchant 清理首尾符号和尾缀', () => {
    expect(cleanMerchant('「美团」')).toBe('美团');
    expect(cleanMerchant('张三的转账')).toBe('张三');
    expect(cleanMerchant('张三的')).toBe('张三');
    expect(extractExternalId('转账单号：4500000623')).toBe('4500000623');
    expect(cleanMerchant('   ')).toBeNull();
    expect(extractByPatterns('向美团付款¥35.00', [/向(.+?)(?:付款|转账|支付)/])).toBe('美团');
    expect(extractByPatterns('无商户信息', [/商户[:：]\s*(.+)/])).toBeNull();
    expect(cleanMerchant('超长商户名称'.repeat(10))).toHaveLength(30);
  });

  it('detectSelfTransfer 语境判定', () => {
    expect(detectSelfTransfer('信用卡还款成功¥500.00', null)).toBe(true);
    expect(detectSelfTransfer('零钱提现¥100.00', null)).toBe(true);
    expect(detectSelfTransfer('转入余额宝¥200.00', null)).toBe(true);
    expect(detectSelfTransfer('花呗还款成功¥300.00', null)).toBe(true);
    expect(detectSelfTransfer('本人账户转账¥100.00', null)).toBe(true);
    expect(detectSelfTransfer('花呗付款成功¥20.00', null)).toBe(false);
    expect(detectSelfTransfer('使用余额宝支付¥5.00', null)).toBe(false);
    expect(detectSelfTransfer('使用余额宝付款¥5.00', '收款方 张三')).toBe(false);
    expect(detectSelfTransfer('使用花呗付款¥5.00', null)).toBe(false);
    expect(detectSelfTransfer('余额宝转出到银行卡¥100.00', null)).toBe(true);
    expect(detectSelfTransfer('转入零钱通¥100.00', null)).toBe(true);
    expect(detectSelfTransfer('您尾号1234的信用卡消费人民币88.00元', '京东商城')).toBe(false);
    expect(detectSelfTransfer('向美团付款¥35.00', '美团')).toBe(false);
  });

  it('buildCandidate 映射方向、分类提示与本人划转', () => {
    expect(buildCandidate({ direction: 'refund', amount: 100, merchant: '美团', externalId: null, text: '已退款¥1.00' })).toEqual({
      type: 'refund', amount: 100, merchant: '美团', externalId: null, categoryHint: '退款',
    });
    expect(buildCandidate({ direction: 'income', amount: 100, merchant: null, externalId: null, text: '收款到账¥1.00' })).toEqual({
      type: 'income', amount: 100, merchant: null, externalId: null, categoryHint: null,
    });
    expect(buildCandidate({ direction: 'expense', amount: 100, merchant: '张三', externalId: null, text: '向张三转账¥1.00' })).toEqual({
      type: 'expense', amount: 100, merchant: '张三', externalId: null, categoryHint: '转账与往来',
    });
    expect(buildCandidate({ direction: 'expense', amount: 100, merchant: null, externalId: null, text: '信用卡还款成功¥1.00' })).toEqual({
      type: 'transfer', amount: 100, merchant: null, externalId: null, categoryHint: '转账与往来',
    });
    expect(buildCandidate({ direction: 'expense', amount: 100, merchant: '美团', externalId: null, text: '向美团付款¥1.00' })).toEqual({
      type: 'expense', amount: 100, merchant: '美团', externalId: null, categoryHint: null,
    });
    expect(buildCandidate({ direction: 'pending', amount: 100, merchant: null, externalId: null, text: '请收款¥1.00' })).toBeNull();
    expect(buildCandidate({ direction: 'unknown', amount: 100, merchant: null, externalId: null, text: 'x' })).toBeNull();
  });

  it('buildCandidateFromText 无金额、待收款、方向未知返回 null', () => {
    expect(buildCandidateFromText({ text: '请收款¥50.00', merchantPatterns: [] })).toBeNull();
    expect(buildCandidateFromText({ text: '已支付', merchantPatterns: [] })).toBeNull();
    expect(buildCandidateFromText({ text: '你好', merchantPatterns: [] })).toBeNull();
    expect(buildCandidateFromText({ text: '已支付¥12.50', merchantPatterns: [] })).toMatchObject({ type: 'expense', amount: 1250 });
  });

  it('toDedupeType 把 refund 归为 income', () => {
    expect(toDedupeType('refund')).toBe('income');
    expect(toDedupeType('transfer')).toBe('transfer');
    expect(toDedupeType('expense')).toBe('expense');
  });
});
