import { formatDateButton } from '../../lib/date';

/** 2026年12月26日 09:00 */
export function formatRunAt(iso: string): string {
  return `${formatDateButton(iso)} ${iso.slice(11, 16)}`;
}
