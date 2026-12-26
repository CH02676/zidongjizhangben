import type { AutoEntryChannel, AutoEntrySource } from '../../db/types';
import { isBankSmsSender } from './parsers/sms';

export const WECHAT_PACKAGE = 'com.tencent.mm';
export const ALIPAY_PACKAGE = 'com.eg.android.AlipayGphone';

/** 与 Kotlin 侧 AutoEntryPackages.BANK_PACKAGES 保持一致。 */
export const BANK_PACKAGES: Record<string, string> = {
  'cmb.pb': '招商银行',
  'com.icbc': '工商银行',
  'com.chinamworld.main': '建设银行',
  'com.android.bankabc': '农业银行',
  'com.chinamworld.bocmbci': '中国银行',
  'com.bankcomm.Bankcomm': '交通银行',
  'com.yitong.mbank.psbc': '邮储银行',
  'com.ecitic.bank.mobile': '中信银行',
  'cn.com.spdb.mobilebank.per': '浦发银行',
  'com.cib.cibmb': '兴业银行',
  'cn.com.cmbc.newmbank': '民生银行',
  'com.cebbank.mobile.cemb': '光大银行',
  'com.pingan.paces.ccms': '平安银行',
  'com.cgbchina.xpt': '广发银行',
};

/** 常用消费类 App：只转发通知，解析以退款/支付类通知为主，营销与物流通知由解析器过滤。与 Kotlin 侧 AutoEntryPackages.APP_PACKAGES 保持一致。 */
export const APP_PACKAGES: Record<string, string> = {
  'com.sankuai.meituan': '美团',
  'com.dianping.v1': '大众点评',
  'com.taobao.eleme': '饿了么',
  'me.ele': '饿了么',
  'com.taobao.taobao': '淘宝',
  'com.tmall.wireless': '天猫',
  'com.jingdong.app.mall': '京东',
  'com.xunmeng.pinduoduo': '拼多多',
  'com.achievo.vipshop': '唯品会',
  'com.ss.android.ugc.aweme': '抖音',
};

export function resolveSourceFromPackage(packageName: string | null | undefined): AutoEntrySource | null {
  if (!packageName) return null;
  if (packageName === WECHAT_PACKAGE) return 'wechat';
  if (packageName === ALIPAY_PACKAGE) return 'alipay';
  if (packageName in BANK_PACKAGES) return 'bank';
  if (packageName in APP_PACKAGES) return 'app';
  return null;
}

export interface SourceResolveEvent {
  channel: AutoEntryChannel;
  packageName: string | null;
  sender?: string | null;
  text: string;
}

export function resolveSource(event: SourceResolveEvent): AutoEntrySource | null {
  if (event.channel === 'sms') return isBankSmsSender(event.sender ?? '', event.text) ? 'sms' : null;
  return resolveSourceFromPackage(event.packageName);
}
