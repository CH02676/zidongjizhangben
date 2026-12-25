const { withAppBuildGradle, withGradleProperties, AndroidConfig } = require('expo/config-plugins');

// 低内存机器（当前开发机为 Windows）可复现构建所需的 Gradle 属性。
// 这些属性写入生成的 android/gradle.properties，因此 `expo prebuild --clean` 后不会丢失。
// minSdkVersion、cmakeVersion、buildArchs 由 app.json 中的 expo-build-properties 插件设置。
//
// 除 Gradle 参数外，低内存模式还会给 app 模块的 CMake 配置编译 job pool（compile=2）。
// 原因：Ninja 默认按「CPU 核数 + 2」并行编译 C++（12 核机器会开 14 个 clang++），
// 在提交内存紧张时会耗尽内存导致 `:app:buildCMakeDebug[arm64-v8a]` 失败
// （ninja: exception 0xE06D7363 / failed to create minidump: paging file is too small）。
// 该项通过 generated android/app/build.gradle 的 defaultConfig.externalNativeBuild.cmake.arguments
// 传入，属于旧 DSL，仅在 `android.newDsl=false`（Expo 模板默认）下使用。
//
// 默认仅在 Windows 上启用低内存设置，其它平台跳过，避免把单机 workaround 强加给所有环境。
// 可通过环境变量覆盖：
//   JISHIB_GRADLE_LOW_MEMORY=1|0（或 true|false、on|off）强制开启/关闭
//   JISHIB_GRADLE_JVM_ARGS=... 覆盖 org.gradle.jvmargs（例如 release R8 构建需要更大堆：
//     JISHIB_GRADLE_JVM_ARGS="-Xmx3g -XX:MaxMetaspaceSize=768m"；也可在命令行传
//     -Dorg.gradle.jvmargs="-Xmx3g"）
const DEFAULT_JVM_ARGS = '-Xmx1536m -XX:MaxMetaspaceSize=384m -XX:ReservedCodeCacheSize=128m';
const CMAKE_JOB_POOL_ARGUMENTS = [
  '"-DCMAKE_JOB_POOLS=compile=2"',
  '"-DCMAKE_JOB_POOL_COMPILE=compile"',
];
const EXTERNAL_NATIVE_BUILD_LINES = [
  'externalNativeBuild {',
  '    cmake {',
  `        arguments ${CMAKE_JOB_POOL_ARGUMENTS.join(', ')}`,
  '    }',
  '}',
];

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

function applyCmakeJobPools(contents) {
  if (!lowMemoryEnabled() || contents.includes('CMAKE_JOB_POOLS')) {
    return contents;
  }
  // \r? 兼容 CRLF 换行；复用 defaultConfig 行的缩进，避免不同模板缩进下错位
  const marker = /^([ \t]*)defaultConfig[ \t]*\{\r?$/m;
  if (!marker.test(contents)) {
    return contents;
  }
  const eol = contents.includes('\r\n') ? '\r\n' : '\n';
  return contents.replace(marker, (line, indent) => {
    const inserted = EXTERNAL_NATIVE_BUILD_LINES.map((l) => `${indent}${l}`).join(eol);
    return `${line.replace(/\r$/, '')}${eol}${inserted}`;
  });
}

module.exports = function withAndroidBuildConfig(config) {
  config = withGradleProperties(config, (config) => {
    for (const [key, value] of Object.entries(resolveGradleProperties())) {
      config.modResults = AndroidConfig.BuildProperties.updateAndroidBuildProperty(
        config.modResults,
        key,
        value
      );
    }
    return config;
  });
  config = withAppBuildGradle(config, (config) => {
    config.modResults.contents = applyCmakeJobPools(config.modResults.contents);
    return config;
  });
  return config;
};

module.exports.resolveGradleProperties = resolveGradleProperties;
module.exports.lowMemoryEnabled = lowMemoryEnabled;
module.exports.applyCmakeJobPools = applyCmakeJobPools;
