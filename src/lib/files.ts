import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { decodeCsvBase64 } from '@/features/csv-import/encoding';

export interface ShareTextResult {
  uri: string;
  shared: boolean;
}

export interface PickedTextFile {
  name: string;
  content: string;
}

/** 把文本写入缓存文件并调起系统分享面板（保存/发送到其它应用）。 */
export async function writeAndShareText(
  filename: string,
  content: string,
  mimeType: string,
  dialogTitle: string,
): Promise<ShareTextResult> {
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('无法访问本地存储');
  const uri = `${directory}${filename}`;
  await FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 });
  const shared = await Sharing.isAvailableAsync();
  if (shared) {
    await Sharing.shareAsync(uri, { mimeType, dialogTitle, UTI: mimeType });
  }
  return { uri, shared };
}

/** 选择并读取一个文本文件（用于导入 CSV 账单或恢复备份）；取消返回 null。 */
export async function pickTextFile(): Promise<PickedTextFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
  return { name: asset.name, content: decodeCsvBase64(base64) };
}
