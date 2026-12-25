const { withGradleProperties, AndroidConfig } = require('expo/config-plugins');

// 低内存机器（当前开发机为 Windows）可复现构建所需的 Gradle 属性。
// 这些属性写入生成的 android/gradle.properties，因此 `expo prebuild --clean` 后不会丢失。
// minSdkVersion、cmakeVersion、buildArchs 由 app.json 中的 expo-build-properties 插件设置。
//
// 默认仅在 Windows 上启用低内存设置，其它平台跳过，避免把单机 workaround 强加给所有环境。
// 可通过环境变量覆盖：
//   JISHIB_GRADLE_LOW_MEMORY=1|0（或 true|false、on|off）强制开启/关闭
//   JISHIB_GRADLE_JVM_ARGS=... 覆盖 org.gradle.jvmargs（例如 release R8 构建需要更大堆：
//     JISHIB_GRADLE_JVM_ARGS="-Xmx3g -XX:MaxMetaspaceSize=768m"；也可在命令行传
//     -Dorg.gradle.jvmargs="-Xmx3g"）
const DEFAULT_JVM_ARGS = '-Xmx1536m -XX:MaxMetaspaceSize=384m -XX:ReservedCodeCacheSize=128m';

function lowMemoryEnabled() {
  const raw = (process.env.JISHIB_GRADLE_LOW_MEMORY || '').trim().toLowerCase();
  if (['1', 'true', 'on'].includes(raw)) {
    return true;
  }
  if (['0', 'false', 'off'].includes(raw)) {
    return false;
  }
  return process.platform === 'win32';
}

function resolveGradleProperties() {
  const properties = {};

  if (lowMemoryEnabled()) {
    properties['org.gradle.jvmargs'] = DEFAULT_JVM_ARGS;
    properties['org.gradle.parallel'] = 'false';
    properties['org.gradle.workers.max'] = '1';
    properties['kotlin.compiler.execution.strategy'] = 'in-process';
  }

  if (process.env.JISHIB_GRADLE_JVM_ARGS) {
    properties['org.gradle.jvmargs'] = process.env.JISHIB_GRADLE_JVM_ARGS;
  }

  return properties;
}

module.exports = function withAndroidBuildConfig(config) {
  return withGradleProperties(config, (config) => {
    for (const [key, value] of Object.entries(resolveGradleProperties())) {
      config.modResults = AndroidConfig.BuildProperties.updateAndroidBuildProperty(
        config.modResults,
        key,
        value
      );
    }
    return config;
  });
};

module.exports.resolveGradleProperties = resolveGradleProperties;
module.exports.lowMemoryEnabled = lowMemoryEnabled;
