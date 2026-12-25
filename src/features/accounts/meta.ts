import type { AccountType } from '../../db/types';

export const ACCOUNT_TYPES: { type: AccountType; label: string; icon: string }[] = [
  { type: 'cash', label: '现金', icon: '💵' },
  { type: 'debit', label: '储蓄卡', icon: '🏦' },
  { type: 'credit', label: '信用卡', icon: '💳' },
  { type: 'wechat', label: '微信零钱', icon: '💚' },
  { type: 'alipay', label: '支付宝余额', icon: '💙' },
  { type: 'other', label: '其他', icon: '🪙' },
];

export const ACCOUNT_TYPE_VALUES: AccountType[] = ACCOUNT_TYPES.map((t) => t.type);

export function accountTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPES.find((t) => t.type === type)?.label ?? '其他';
}

export function accountTypeIcon(type: AccountType): string {
  return ACCOUNT_TYPES.find((t) => t.type === type)?.icon ?? '🪙';
}
