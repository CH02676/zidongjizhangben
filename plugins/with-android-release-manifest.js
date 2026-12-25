const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

// release 构建不申请联网与存储/悬浮窗权限（见设计文档 §7.3、§10）。
// 这些权限由 Expo 模板写入主 manifest，debug/development 构建仍需要 INTERNET 连接 Metro。
// 因此不修改主 manifest，而是在 release source set 写入单独的 AndroidManifest.xml，
// 用 tools:node="remove" 在 manifest merge 时仅从 release 变体中移除，debug 构建不受影响。
const REMOVED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.SYSTEM_ALERT_WINDOW',
];

const RELEASE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
${REMOVED_PERMISSIONS.map(
  (permission) => `  <uses-permission android:name="${permission}" tools:node="remove"/>`
).join('\n')}
</manifest>
`;

module.exports = function withAndroidReleaseManifest(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const manifestPath = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'src',
        'release',
        'AndroidManifest.xml'
      );
      await fs.promises.mkdir(path.dirname(manifestPath), { recursive: true });
      await fs.promises.writeFile(manifestPath, RELEASE_MANIFEST, 'utf8');
      return config;
    },
  ]);
};

module.exports.REMOVED_PERMISSIONS = REMOVED_PERMISSIONS;
