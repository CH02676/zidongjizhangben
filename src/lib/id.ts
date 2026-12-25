/** 生成本地唯一 ID：base36 时间戳 + 8 位 base36 随机串。仅用于本机主键，不用于安全场景。 */
export function newId(): string {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `${time}-${rand}`;
}
