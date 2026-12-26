import { parseBankEvent } from '../src/features/auto-entry/parsers/bank';

describe('银行 App 通知解析器', () => {
  it('储蓄卡支出（含尾号、日期时间、余额）→ 支出', () => {
    expect(parseBankEvent({
      title: '招商银行',
      text: '您尾号1234的储蓄卡12月25日12:30支出人民币12.00元，余额1000.00元',
    })).toEqual({ type: 'expense', amount: 1200, merchant: null, externalId: null, categoryHint: null });
  });

  it('信用卡消费 + 商户 → 支出且不误判为本人划转', () => {
    expect(parseBankEvent({
      title: '招商银行',
      text: '您尾号1234的信用卡消费人民币88.00元，商户：京东商城',
    })).toMatchObject({ type: 'expense', amount: 8800, merchant: '京东商城', categoryHint: null });
  });

  it('收入入账 + 对方户名 → 收入', () => {
    expect(parseBankEvent({
      title: '工商银行',
      text: '您尾号1234的账户收入人民币500.00元，对方户名：张三',
    })).toMatchObject({ type: 'income', amount: 50000, merchant: '张三' });
  });

  it('转账支出 → 支出提示「转账与往来」；信用卡还款 → transfer', () => {
    expect(parseBankEvent({ title: '建设银行', text: '您尾号1234的账户转账支出人民币200.00元' })).toMatchObject({
      type: 'expense', amount: 20000, categoryHint: '转账与往来',
    });
    expect(parseBankEvent({ title: '招商银行', text: '您尾号1234的信用卡还款人民币500.00元' })).toMatchObject({ type: 'transfer', amount: 50000 });
  });

  it('退款 → refund；验证码/营销/无金额 → null', () => {
    expect(parseBankEvent({ title: '农业银行', text: '您尾号1234的账户退款人民币25.00元' })).toMatchObject({ type: 'refund', amount: 2500 });
    expect(parseBankEvent({ title: '工商银行', text: '验证码123456，您正在进行支付，请勿泄露' })).toBeNull();
    expect(parseBankEvent({ title: '招商银行', text: '信用卡账单已出，点击查看' })).toBeNull();
    expect(parseBankEvent({ title: '招商银行', text: '您尾号1234的储蓄卡支出人民币10.00元' })).toMatchObject({ type: 'expense', amount: 1000 });
  });
});
