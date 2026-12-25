import { isBankSmsSender, parseSmsEvent } from '../src/features/auto-entry/parsers/sms';

describe('银行短信解析器', () => {
  it('识别银行短号与带银行签名的长号码', () => {
    expect(isBankSmsSender('95588')).toBe(true);
    expect(isBankSmsSender('95555', '')).toBe(true);
    expect(isBankSmsSender('10690001', '【招商银行】您尾号1234账户支出人民币10.00元')).toBe(true);
    expect(isBankSmsSender('10086', '【中国移动】您的话费')).toBe(false);
    expect(isBankSmsSender('', '【招商银行】')).toBe(false);
    expect(isBankSmsSender('10690001', '【某某科技】验证码123456')).toBe(false);
  });

  it('支出（消费）→ 支出', () => {
    expect(parseSmsEvent({
      title: '', sender: '95588',
      text: '【工商银行】您尾号1234账户12月25日12:30支出(消费)人民币12.00元，余额5678.90元',
    })).toEqual({ type: 'expense', amount: 1200, merchant: null, externalId: null, categoryHint: null });
  });

  it('收入入账 + 对方户名 → 收入', () => {
    expect(parseSmsEvent({
      title: '', sender: '95555', text: '【招商银行】您尾号1234账户收入人民币500.00元，对方户名：李四',
    })).toMatchObject({ type: 'income', amount: 50000, merchant: '李四' });
  });

  it('转账支出 → 支出提示「转账与往来」；退款 → refund；信用卡还款 → transfer', () => {
    expect(parseSmsEvent({
      title: '', sender: '95533', text: '【建设银行】您尾号1234账户转账支出人民币200.00元',
    })).toMatchObject({ type: 'expense', amount: 20000, categoryHint: '转账与往来' });
    expect(parseSmsEvent({
      title: '', sender: '95599', text: '【农业银行】您尾号1234账户退款收入人民币25.00元',
    })).toMatchObject({ type: 'refund', amount: 2500, categoryHint: '退款' });
    expect(parseSmsEvent({
      title: '', sender: '95588', text: '【工商银行】您尾号1234信用卡还款人民币500.00元',
    })).toMatchObject({ type: 'transfer', amount: 50000 });
  });

  it('带单号的短信提取单号', () => {
    expect(parseSmsEvent({
      title: '', sender: '95588', text: '【工商银行】您尾号1234账户支出人民币12.00元，流水号：202612250001',
    })).toMatchObject({ type: 'expense', amount: 1200, externalId: '202612250001' });
  });

  it('验证码、营销、非银行号码、缺金额 → null', () => {
    expect(parseSmsEvent({ title: '', sender: '95588', text: '【工商银行】验证码123456，您正在登录，请勿泄露' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '95555', text: '【招商银行】账单分期优惠活动，回复T退订' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '10086', text: '【中国移动】您的话费支出人民币10.00元' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '95588', text: '【工商银行】您尾号1234账户支出人民币' })).toBeNull();
    expect(parseSmsEvent({ title: '', sender: '', text: '【工商银行】您尾号1234账户支出人民币12.00元' })).toBeNull();
  });
});
