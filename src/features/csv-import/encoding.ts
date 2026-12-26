import { Buffer } from 'buffer';
import iconv from 'iconv-lite';

/**
 * 把账单文件字节解码为文本：优先 UTF-8；出现替换字符（说明不是合法 UTF-8）时按 GB18030 解码，
 * 兼容支付宝导出的 GBK/GB18030 编码 CSV。
 */
export function decodeCsvBytes(bytes: Uint8Array): string {
  const buffer = Buffer.from(bytes);
  const utf8 = iconv.decode(buffer, 'utf8');
  if (!utf8.includes('�')) return utf8;
  const gb = iconv.decode(buffer, 'gb18030');
  return gb.includes('�') ? utf8 : gb;
}

export function decodeCsvBase64(base64: string): string {
  return decodeCsvBytes(Buffer.from(base64, 'base64'));
}
