import type { AccountType } from './types';

export interface DefaultCategorySeed {
  name: string;
  icon: string;
  color: string;
  children?: string[];
}

export const DEFAULT_ACCOUNTS: { name: string; type: AccountType; icon: string; color: string }[] = [
  { name: '现金', type: 'cash', icon: '💵', color: '#30A46C' },
  { name: '微信零钱', type: 'wechat', icon: '💚', color: '#30A46C' },
  { name: '支付宝余额', type: 'alipay', icon: '💙', color: '#3B6CF6' },
  { name: '银行卡', type: 'debit', icon: '🏦', color: '#3B6CF6' },
  { name: '信用卡', type: 'credit', icon: '💳', color: '#E5484D' },
];

export const DEFAULT_EXPENSE_CATEGORIES: DefaultCategorySeed[] = [
  { name: '餐饮', icon: '🍜', color: '#F76808', children: ['早餐', '午餐', '晚餐', '零食', '饮料'] },
  { name: '交通', icon: '🚌', color: '#3B6CF6', children: ['公交地铁', '打车', '加油', '停车'] },
  { name: '购物', icon: '🛍️', color: '#E93D82' },
  { name: '日用', icon: '🧴', color: '#12A594' },
  { name: '居家', icon: '🏠', color: '#8E4EC6', children: ['房租', '水电燃气', '物业'] },
  { name: '通讯', icon: '📱', color: '#3B6CF6' },
  { name: '娱乐', icon: '🎮', color: '#8E4EC6' },
  { name: '医疗', icon: '💊', color: '#E5484D' },
  { name: '学习', icon: '📚', color: '#FFB224' },
  { name: '人情礼物', icon: '🎁', color: '#E93D82' },
  { name: '转账与往来', icon: '💸', color: '#6B7280', children: ['还款', '人情往来', '红包', '其他往来'] },
  { name: '其他', icon: '📦', color: '#6B7280' },
];

export const DEFAULT_INCOME_CATEGORIES: DefaultCategorySeed[] = [
  { name: '工资', icon: '💰', color: '#30A46C' },
  { name: '奖金', icon: '🧧', color: '#E5484D' },
  { name: '兼职', icon: '💼', color: '#3B6CF6' },
  { name: '理财收益', icon: '📈', color: '#30A46C' },
  { name: '红包', icon: '🧧', color: '#E93D82' },
  { name: '退款', icon: '↩️', color: '#12A594' },
  { name: '其他收入', icon: '✨', color: '#6B7280' },
];
