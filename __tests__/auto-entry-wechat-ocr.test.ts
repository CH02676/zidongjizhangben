import { parseAutoEntryEvent } from '../src/features/auto-entry/parsers/index';

function parseWechatOcr(lines: string[], postedAt = '2026-12-26T12:00:00') {
  return parseAutoEntryEvent({
    channel: 'accessibility', packageName: 'com.tencent.mm', title: '',
    text: lines.join('\n'), postedAt,
  }, 'wechat');
}

describe('微信界面 / OCR 多行文本解析', () => {
  it('支付成功页裸金额与邻近商户（通知横幅遮挡支付成功时用摇一摇+完成兜底）', () => {
    expect(parseWechatOcr(['支付成功', '0.01', '摇一摇,有优惠', '完成', '曹红(*红)'])).toMatchObject({
      type: 'expense', amount: 1, merchant: '曹红(*红)',
    });
    expect(parseWechatOcr([
      '12:52', '微信·现在掌', '1个联系人发来1条消息', '35.7', 'KB/S',
      '曹红(*红)', '0.01', '摇一摇,有优惠', '完成', 'l|92)',
    ])).toMatchObject({ type: 'expense', amount: 1, merchant: '曹红(*红)' });
  });

  it('微信交易详情/账单详情页：负号金额、商户、交易单号', () => {
    const meituan = [
      '服务', '会员', '交易详情', '美团', '-11.00', '美团',
      '当前状态', '支付成功', '支付时间', '2026年12月25日 18:26:06',
      '商品', '潮味鲜·潮汕猪杂汤粉（长征西店）-美团App-26122511200700001302535757728081',
      '收单机构', '北京钱袋宝支付技术有限公司', '支付方式', '零钱通',
      '交易单号', '450000238202612255890895525',
      '商户单号', '20261225182547U80491529053127142',
      '交易服务', '对订单有疑惑', '发起群收款',
    ];
    expect(parseWechatOcr(meituan)).toEqual({
      type: 'expense', amount: 1100, merchant: '美团', externalId: '450000238202612255890895525',
      categoryHint: null, occurredAt: '2026-12-25T18:26:06',
    });

    const didi = [
      '滴滴出行', '喜欢', '等323万+人喜欢', '小程序', '更多优惠', '服务', '会员', '交易详情',
      '-14.40', '滴滴出行', '当前状态', '支付成功', '支付时间', '2026年12月25日 09:18:47',
      '商品', '特惠快车打车-吴师傅-12月25日行程', '商户全称', '滴滴出行科技有限公司',
      '收单机构', '财付通支付科技有限公司', '支付方式', '零钱通',
      '交易单号', '4500000629202612257289047733', '商户单号', '212_202612254197189901878531',
    ];
    expect(parseWechatOcr(didi)).toMatchObject({
      type: 'expense', amount: 1440, merchant: '滴滴出行科技有限公司', externalId: '4500000629202612257289047733',
    });

    const emDash = meituan.map((line) => (line === '-11.00' ? '—11.00' : line));
    expect(parseWechatOcr(emDash)).toMatchObject({ amount: 1100 });
  });

  it('二维码付款账单详情解析金额/商户/单号（支持无「当前状态」标签）', () => {
    const lines = [
      '全部账单', '扫二维码付款-给曹红', '0.01', '当前状态', '支付成功',
      '收款方备注', '二维码收款', '支付方式', '零钱',
      '支付时间', '2026年12月26日 13:49:20',
      '交易单号', '10001073012026122600160426673187',
    ];
    expect(parseWechatOcr(lines)).toMatchObject({
      type: 'expense', amount: 1, merchant: '扫二维码付款-给曹红', externalId: '10001073012026122600160426673187',
      occurredAt: '2026-12-26T13:49:20',
    });
    const noStatus = lines.filter((line) => line !== '当前状态');
    expect(parseWechatOcr(noStatus)).toMatchObject({ amount: 1 });
  });

  it('微信红包领取结果页按收入识别并提示红包分类；未打开/开红包页不识别', () => {
    expect(parseWechatOcr(['微信红包', '¥0.01', '已存入零钱', '恭喜发财，大吉大利'])).toMatchObject({
      type: 'income', amount: 1, merchant: '微信红包', categoryHint: '红包',
    });
    expect(parseWechatOcr(['已领取', '¥1.23'])).toMatchObject({ type: 'income', amount: 123 });
    expect(parseWechatOcr(['微信红包', '开红包', '¥0.01'])).toBeNull();
  });

  it('扫码收款到账页按收入识别；待确认收款页不识别', () => {
    expect(parseWechatOcr(['收款到账', '¥0.01'])).toMatchObject({ type: 'income', amount: 1 });
    expect(parseWechatOcr(['已收款', '¥1.00'])).toMatchObject({ type: 'income', amount: 100 });
    expect(parseWechatOcr(['收款成功', '¥2.00'])).toMatchObject({ type: 'income', amount: 200 });
    expect(parseWechatOcr(['微信转账', '¥1.00', '确认收款'])).toBeNull();
    expect(parseWechatOcr(['待你确认收款', '¥1.00'])).toBeNull();
  });

  it('转账详情页：待对方确认/对方已收款按支出，收转账按收入', () => {
    expect(parseWechatOcr([
      '转账详情', '转账给张三', '-10.00', '待对方确认收款',
      '1天后未领取将退回', '转账时间', '2026年12月26日 15:00:00', '转账单号', '4500000623202612262846144228',
    ])).toMatchObject({
      type: 'expense', amount: 1000, merchant: '张三', categoryHint: '转账与往来',
      occurredAt: '2026-12-26T15:00:00', externalId: '4500000623202612262846144228',
    });
    expect(parseWechatOcr(['转账详情', '转账给张三', '-10.00', '对方已收款', '转账时间', '2026年12月26日 15:00:00'])).toMatchObject({
      type: 'expense', amount: 1000, merchant: '张三',
    });
    expect(parseWechatOcr(['已收款', '¥10.00', '微信转账', '来自张三'])).toMatchObject({ type: 'income', amount: 1000 });
    expect(parseWechatOcr(['微信转账', '¥10.00', '张三向你转账'])).toMatchObject({ type: 'income', amount: 1000, merchant: '张三' });
  });

  it('红包发出后的详情页按支出识别并提示红包分类，过期退款仍按退款', () => {
    const sent = [
      'Ttkl的红包', '恭喜发财，大吉大利',
      '红包金额0.01元，等待对方领取',
      '未领取的红包，将于24小时后发起退款',
    ];
    expect(parseWechatOcr(sent)).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
    expect(parseWechatOcr([
      'Ttkl的红包', '恭喜发财，大吉大利',
      '红包金额0.01元，已被领完', '时天宇领取了你的红包',
    ])).toMatchObject({ type: 'expense', amount: 1, merchant: null, categoryHint: '红包' });
    // OCR 误读/状态文案为「已领取」的发出红包详情页（带红包金额，且没有收款方的已存入零钱）仍是支出
    expect(parseWechatOcr(['Ttkl的红包', '红包金额0.01元，已领取'])).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
    expect(parseWechatOcr(['Ttkl的红包', '红包金额0.01元，已被领取'])).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
    // 页面只加载一部分（缺「红包金额/等待对方领取」）且出现「已领取」时，仍按发出红包支出，不误记收入
    expect(parseWechatOcr(['Ttkl的红包', '恭喜发财，大吉大利', '0.01元', '已领取'])).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
    // OCR 误读的祝福语/状态行不会成为商户
    expect(parseWechatOcr([
      'Ttkl的红包', '我也不要发财,大吉大秒', '0.01元', '未领取',
    ])).toMatchObject({ type: 'expense', amount: 1, merchant: null, categoryHint: '红包' });
    // 商户不取状态行「未领取」
    expect(parseWechatOcr([
      'Ttkl的红包', '恭喜发财，大吉大利', '0.01元', '未领取',
      '未领取的红包，将于24小时后发起退款',
    ])).toMatchObject({ type: 'expense', amount: 1, merchant: null, categoryHint: '红包' });
    // 领取后详情页（即使带已存入零钱说明）仍按发出红包支出
    expect(parseWechatOcr([
      'Ttkl的红包', '恭喜发财，大吉大利', '红包金额0.01元，已被领完', '已存入零钱',
    ])).toMatchObject({ type: 'expense', amount: 1, merchant: null, categoryHint: '红包' });
    // 收款方红包结果页带「已存入零钱」仍按收入
    expect(parseWechatOcr(['Ttkl的红包', '红包金额0.01元', '已存入零钱'])).toMatchObject({
      type: 'income', amount: 1, categoryHint: '红包',
    });
    expect(parseWechatOcr(['Ttkl的红包', '红包金额0.01元，已发起退款'])).toMatchObject({
      type: 'refund', amount: 1, categoryHint: '退款',
    });
    // 页面未加载完整/OCR 漏读「等待对方领取」时，只剩「未领取 / 24小时后发起退款」也仍是发出红包支出
    expect(parseWechatOcr(['Ttkl的红包', '0.01元', '未领取', '将于24小时后发起退款'])).toMatchObject({
      type: 'expense', amount: 1, merchant: null, categoryHint: '红包',
    });
    expect(parseWechatOcr(['Ttkl的红包', '0.01元', '未被领取', '24小时后未领取将退回零钱'])).toMatchObject({
      type: 'expense', amount: 1, categoryHint: '红包',
    });
  });

  it('红包领取页残留「开红包」仍识别；发红包结果页按支出；红包退回按退款', () => {
    expect(parseWechatOcr(['微信红包', '¥0.01', '已存入零钱', '开心收下', '开红包'])).toMatchObject({
      type: 'income', amount: 1, categoryHint: '红包',
    });
    expect(parseWechatOcr(['红包已发出', '¥0.01', '等待对方领取'])).toMatchObject({
      type: 'expense', amount: 1, categoryHint: '红包',
    });
    expect(parseWechatOcr(['红包已过期', '¥0.01', '已退回零钱'])).toMatchObject({
      type: 'refund', amount: 1, categoryHint: '退款',
    });
    expect(parseWechatOcr(['红包已过期', '¥0.01', '已存入零钱'])).toMatchObject({
      type: 'refund', amount: 1, categoryHint: '退款',
    });
  });

  it('转账退款详情页识别已退还、转账时间与转账单号', () => {
    expect(parseWechatOcr([
      '交易详情', '转账给张三', '-100.00', '当前状态', '已退还',
      '转账时间', '2026年12月26日 16:00:00', '转账单号', '4500000623202612262846144999',
    ])).toMatchObject({
      type: 'refund', amount: 10000, merchant: '张三', occurredAt: '2026-12-26T16:00:00',
      externalId: '4500000623202612262846144999', categoryHint: '退款',
    });
    expect(parseWechatOcr(['转账详情', '¥0.01', '已被退还'])).toMatchObject({ type: 'refund', amount: 1 });
  });

  it('支付凭证页保持兼容，退款按收入/退款处理', () => {
    expect(parseWechatOcr(['微信支付凭证', '¥ 0.01', '收款方', '曹红', '交易状态', '支付成功，对方已收款', '查看账单详情'])).toMatchObject({
      type: 'expense', amount: 1, merchant: '曹红',
    });
    expect(parseWechatOcr(['退款成功', '¥19.90', '已退回零钱'])).toMatchObject({ type: 'refund', amount: 1990, categoryHint: '退款' });
  });

  it('确认支付/密码/失败/待支付页面与多金额页面不入账', () => {
    expect(parseWechatOcr(['付款给个人', '曹红(*红)', '金额', '¥0.01', '添加备注', '付款', '微信支付'])).toBeNull();
    expect(parseWechatOcr(['支付成功', '确认付款', '¥0.01'])).toBeNull();
    expect(parseWechatOcr(['支付成功', '请输入支付密码', '¥0.01'])).toBeNull();
    expect(parseWechatOcr(['支付失败', '¥0.01'])).toBeNull();
    expect(parseWechatOcr(['待支付', '¥0.01'])).toBeNull();
    expect(parseWechatOcr(['支付成功', '¥28.50', '¥30.00'])).toBeNull();
  });

  it('解析支付时间：支持同行/换行、OCR 误读「时问」与中英文格式，未展示时间时缺省', () => {
    expect(parseWechatOcr(['支付成功', '¥0.01', '支付时间 2026-12-26 13:49:20'])).toMatchObject({
      occurredAt: '2026-12-26T13:49:20',
    });
    expect(parseWechatOcr(['支付成功', '¥0.01', '支付时问', '2026年12月26日 13:49'])).toMatchObject({
      occurredAt: '2026-12-26T13:49:00',
    });
    expect(parseWechatOcr(['支付成功', '¥0.01', '支付时间', '2026年12月26日 13:49'])).toMatchObject({
      occurredAt: '2026-12-26T13:49:00',
    });
    expect(parseWechatOcr(['支付成功', '¥0.01', '收款方', '美团'])).not.toHaveProperty('occurredAt');
  });

  it('账单详情页有账单标记但缺少支付时间与交易单号时忽略（页面未加载完整/OCR 漏读）', () => {
    expect(parseWechatOcr(['交易详情', '美团', '-59.90', '当前状态', '支付成功'])).toBeNull();
    expect(parseWechatOcr(['交易详情', '美团', '-59.90', '交易单号'])).toBeNull();
    expect(parseWechatOcr(['退款成功', '-59.90', '交易单号', '4500000623202612262846144228'])).toBeNull();
  });

  it('退款详情页识别退款时间并作为发生时间', () => {
    expect(parseWechatOcr([
      '退款成功', '-59.90', '退款时间', '2026年12月26日 15:24:29',
      '交易单号', '4500000623202612262846144228',
    ])).toMatchObject({
      type: 'refund', amount: 5990, occurredAt: '2026-12-26T15:24:29', externalId: '4500000623202612262846144228',
    });
  });

  it('退款详情页底部操作文案不当作商户', () => {
    const lines = [
      '退款成功', '-59.90', '当前状态', '已退款',
      '支付时间', '2026年12月26日 15:24:29',
      '此商户的交易 申请电子凭证 联系商家 商家电话 公众号 本服务由财付通支付科技有限公司提供',
      '交易单号', '4500000623202612262846144228',
    ];
    expect(parseWechatOcr(lines)).toMatchObject({
      type: 'refund', amount: 5990, merchant: null, externalId: '4500000623202612262846144228',
      occurredAt: '2026-12-26T15:24:29', categoryHint: '退款',
    });
  });

  it('聊天页/聊天截图（输入栏、文件传输助手、记账本界面）不误识别', () => {
    expect(parseWechatOcr([
      '文件传输助手', '待确认', '$$¥0.01', '按住 说话', '自动记账',
    ])).toBeNull();
    expect(parseWechatOcr([
      '吗 Trois 11月16日 [图片] 刘泽政、陈导、曹仟禧', '¥0.01', '支付成功', '按住 转文字',
    ])).toBeNull();
    expect(parseWechatOcr(['吗 Trois 11月16日 [图片]', '¥7.14', '已支付'])).toBeNull();
  });
});
