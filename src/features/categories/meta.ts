import type { CategoryKind } from '../../db/types';

export const CATEGORY_KIND_LABEL: Record<CategoryKind, string> = { expense: '支出', income: '收入' };

export const CATEGORY_ICON_CHOICES = [
  '🍜', '🍔', '☕', '🚌', '🚕', '🛍️', '🧴', '🏠', '📱', '🎮', '💊', '📚', '🎁', '💸', '📦',
  '💰', '🧧', '💼', '📈', '✨', '✈️', '🎬', '👕', '⚽', '🐱',
];

export const CATEGORY_COLOR_CHOICES = [
  '#E5484D', '#F76808', '#FFB224', '#30A46C', '#12A594', '#3B6CF6', '#8E4EC6', '#E93D82', '#6B7280',
];
