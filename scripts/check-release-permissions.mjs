// 校验 release 变体的权限基线（可在 CI 中于 `expo prebuild` 之后运行）。
// 依赖 `npx expo prebuild --platform android` 生成的 android/ 目录。
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainManifestPath = path.join(rootDir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const releaseManifestPath = path.join(
  rootDir,
  'android',
  'app',
  'src',
  'release',
  'AndroidManifest.xml'
);

const REQUIRED_REMOVED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.SYSTEM_ALERT_WINDOW',
];

const failures = [];

if (!existsSync(releaseManifestPath)) {
  failures.push(
    `缺少 release manifest：${path.relative(rootDir, releaseManifestPath)}（请先运行 npx expo prebuild --platform android）`
  );
} else {
  const releaseManifest = readFileSync(releaseManifestPath, 'utf8');
  for (const permission of REQUIRED_REMOVED_PERMISSIONS) {
    const escaped = permission.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      `<uses-permission[^>]*android:name="${escaped}"[^>]*tools:node="remove"[^>]*/>`
    );
    if (!pattern.test(releaseManifest)) {
      failures.push(`release manifest 未移除权限：${permission}`);
    }
  }
}

if (!existsSync(mainManifestPath)) {
  failures.push(
    `缺少主 manifest：${path.relative(rootDir, mainManifestPath)}（请先运行 npx expo prebuild --platform android）`
  );
} else {
  const mainManifest = readFileSync(mainManifestPath, 'utf8');
  if (!/android:allowBackup="false"/.test(mainManifest)) {
    failures.push('主 manifest 未设置 android:allowBackup="false"');
  }
}

if (failures.length > 0) {
  console.error('release 权限基线检查失败：');
  for (const failure of failures) {
    console.error(`  - ${failure}`);
  }
  process.exit(1);
}

console.log(
  `release 权限基线检查通过：release 变体已移除 ${REQUIRED_REMOVED_PERMISSIONS.join(', ')}；主 manifest allowBackup="false"`
);
