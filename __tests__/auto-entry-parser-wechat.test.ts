import { parseWechatEvent } from '../src/features/auto-entry/parsers/wechat';

describe('微信通知解析器', () => {
  it('已支付 → 支出', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '已支付¥12.50' })).toEqual({
      type: 'expense', amount: 1250, merchant: null, externalId: null, categoryHint: null,
    });
  });

  it('向商户付款 → 支出并提取商户与单号', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '微信支付凭证：向美团付款¥35.00，交易单号 4200001234567890' })).toMatchObject({
      type: 'expense', amount: 3500, merchant: '美团', externalId: '4200001234567890', categoryHint: null,
    });
  });

  it('在商户消费、商户名称字段 → 支出', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '在星巴克消费¥32.00' })).toMatchObject({ type: 'expense', amount: 3200, merchant: '星巴克' });
    expect(parseWechatEvent({ title: '微信支付', text: '付款成功¥25.00，商户名称：瑞幸咖啡' })).toMatchObject({ type: 'expense', amount: 2500, merchant: '瑞幸咖啡' });
  });

  it('向个人转账默认按支出、分类提示「转账与往来」', () => {
    expect(parseWechatEvent({ title: '微信转账', text: '你已转账给张三¥100.00' })).toEqual({
      type: 'expense', amount: 10000, merchant: '张三', externalId: null, categoryHint: '转账与往来',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '向李四转账¥200.00' })).toMatchObject({
      type: 'expense', amount: 20000, merchant: '李四', categoryHint: '转账与往来',
    });
  });

  it('收款到账 / 已收款 / 对方已收钱 → 收入', () => {
    expect(parseWechatEvent({ title: '微信收款助手', text: '收款到账¥50.00' })).toEqual({
      type: 'income', amount: 5000, merchant: null, externalId: null, categoryHint: null,
    });
    expect(parseWechatEvent({ title: '微信支付', text: '已收款¥30.00' })).toMatchObject({ type: 'income', amount: 3000, merchant: null });
    expect(parseWechatEvent({ title: '微信支付', text: '张三已收钱¥100.00' })).toMatchObject({ type: 'income', amount: 10000, merchant: '张三' });
    expect(parseWechatEvent({ title: '微信支付', text: '收款¥50.00' })).toMatchObject({ type: 'income', amount: 5000 });
    expect(parseWechatEvent({ title: '微信支付', text: '来自王五的转账¥66.00' })).toMatchObject({ type: 'income', amount: 6600, merchant: '王五' });
    expect(parseWechatEvent({ title: '微信支付', text: '个人收款码到账¥0.01' })).toEqual({
      type: 'income', amount: 1, merchant: null, externalId: null, categoryHint: null,
    });
    // 微信扫码收款到账通知常见文案：微信支付收款0.01元（朋友到店）、成功收款
    expect(parseWechatEvent({ title: '微信收款助手', text: '微信支付收款0.01元' })).toEqual({
      type: 'income', amount: 1, merchant: null, externalId: null, categoryHint: null,
    });
    expect(parseWechatEvent({ title: '微信支付', text: '微信支付收款12.50元（朋友到店）' })).toMatchObject({
      type: 'income', amount: 1250, merchant: null,
    });
    expect(parseWechatEvent({ title: '微信收款助手', text: '成功收款¥8.80' })).toMatchObject({ type: 'income', amount: 880 });
    expect(parseWechatEvent({ title: '微信支付', text: '红包已存入零钱0.01元' })).toMatchObject({ type: 'income', amount: 1, categoryHint: '红包' });
  });

  it('收转账、收红包、发红包与红包/转账退款通知', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '张三向你转账¥88.00' })).toMatchObject({
      type: 'income', amount: 8800, merchant: '张三',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '你收到了李四的转账¥66.00' })).toMatchObject({
      type: 'income', amount: 6600, merchant: '李四',
    });
    expect(parseWechatEvent({ title: '微信红包', text: '你领取了王五的红包¥0.01' })).toMatchObject({
      type: 'income', amount: 1, merchant: '王五', categoryHint: '红包',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '红包已存入零钱0.01元' })).toMatchObject({
      type: 'income', amount: 1, categoryHint: '红包',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '你发了一个红包¥0.01' })).toMatchObject({
      type: 'expense', amount: 1, categoryHint: '红包',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '红包已发出¥0.01' })).toMatchObject({
      type: 'expense', amount: 1, categoryHint: '红包', redPacketStage: 'sent',
    });
    expect(parseWechatEvent({ title: '微信红包', text: '你发出的红包未被领取，¥0.01已退回零钱' })).toMatchObject({
      type: 'refund', amount: 1, categoryHint: '退款',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '你转账给张三的¥100.00已退还' })).toMatchObject({
      type: 'refund', amount: 10000, merchant: '张三', categoryHint: '退款',
    });
    expect(parseWechatEvent({ title: '服务通知', text: '已收到转账¥20.00' })).toMatchObject({
      type: 'income', amount: 2000,
    });
  });

  it('联系人会话里的转账退款卡片通知可识别，普通聊天消息仍忽略', () => {
    expect(parseWechatEvent({ title: '时天宇', text: '[转账] ¥0.01 已退还' })).toMatchObject({
      type: 'refund', amount: 1, categoryHint: '退款',
    });
    expect(parseWechatEvent({ title: '时天宇', text: '[转账] ¥0.01 已被退还' })).toMatchObject({
      type: 'refund', amount: 1,
    });
    expect(parseWechatEvent({ title: '时天宇', text: '¥0.01 已被退还' })).toMatchObject({
      type: 'refund', amount: 1,
    });
    expect(parseWechatEvent({ title: '时天宇', text: '晚上吃饭吗¥12.00' })).toBeNull();
    expect(parseWechatEvent({ title: '时天宇', text: '我已退还¥12.00' })).toBeNull();
  });

  it('发出的红包被领取后（节点单行文本）按红包支出且不带乱码商户', () => {
    expect(parseWechatEvent({ title: '微信支付', text: 'Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 已被领完' })).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '恭喜发财，大吉大利 0.01元 领取了你的红包' })).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
    // 单行节点文本未领取红包页的未来退款提示仍按支出，不误记退款收入
    expect(parseWechatEvent({ title: '微信支付', text: 'Ttkl的红包 恭喜发财，大吉大利 0.01元 未领取 将于24小时后发起退款' })).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包', redPacketStage: 'detail',
    });
    // 多窗口拼接时混入旧转账退款文案，当前红包详情页仍按支出
    expect(parseWechatEvent({ title: '微信支付', text: 'Ttkl的红包 恭喜发财，大吉大利 红包金额0.01元 等待对方领取 转账 ¥0.01 已退还' })).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
  });

  it('退回/退款 → refund 并带「退款」提示', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '已退款¥25.00，原路退回' })).toEqual({
      type: 'refund', amount: 2500, merchant: null, externalId: null, categoryHint: '退款',
    });
    expect(parseWechatEvent({ title: '微信支付', text: '已退回¥100.00' })).toMatchObject({ type: 'refund', amount: 10000 });
  });

  it('本人账户关键词命中 → transfer', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '信用卡还款成功¥500.00' })).toMatchObject({ type: 'transfer', amount: 50000, categoryHint: '转账与往来' });
    expect(parseWechatEvent({ title: '微信支付', text: '零钱提现¥100.00' })).toMatchObject({ type: 'transfer', amount: 10000 });
  });

  it('请收款/待收款、聊天消息、无关通知、缺金额返回 null', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '请收款¥50.00' })).toBeNull();
    expect(parseWechatEvent({ title: '张三', text: '晚上吃饭吗' })).toBeNull();
    expect(parseWechatEvent({ title: '张三', text: '我已支付¥12.00' })).toBeNull();
    expect(parseWechatEvent({ title: '微信支付', text: '已支付' })).toBeNull();
    expect(parseWechatEvent({ title: '', text: '已支付¥12.00' })).toBeNull();
  });

  it('聊天列表整页文本、聊天占位符与过长单行文本不当作付款', () => {
    expect(parseWechatEvent({
      title: '微信支付',
      text: '吗 Trois 11月16日 [图片] 刘泽政、陈导、曹仟禧 已支付¥7.14',
    })).toBeNull();
    expect(parseWechatEvent({ title: '微信支付', text: '【语音】已支付¥7.14' })).toBeNull();
    expect(parseWechatEvent({ title: '微信支付', text: `已支付¥7.14 ${'张三 11月16日 昨天 '.repeat(40)}` })).toBeNull();
    expect(parseWechatEvent({ title: '微信支付', text: '已支付¥7.14 按住 说话' })).toBeNull();
  });

  it('单行文本提取到的商户含空白时丢弃商户，避免拼接文本产生乱码商户', () => {
    expect(parseWechatEvent({ title: '微信支付', text: '已支付¥12.00，向张 三付款' })).toMatchObject({
      type: 'expense', amount: 1200, merchant: null,
    });
  });
});
