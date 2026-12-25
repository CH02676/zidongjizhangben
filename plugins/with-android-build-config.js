const { withGradleProperties, AndroidConfig } = require('expo/config-plugins');

// 低内存 Windows 机器上可复现构建所需的 Gradle 属性。
// 这些属性写入生成的 android/gradle.properties，因此 `expo prebuild --clean` 后不会丢失。
// minSdkVersion、cmakeVersion、buildArchs 由 app.json 中的 expo-build-properties 插件设置。
const GRADLE_PROPERTIES = {
  'org.gradle.jvmargs':
    '-Xmx1536m -XX:MaxMetaspaceSize=384m -XX:ReservedCodeCacheSize=128m',
  'org.gradle.parallel': 'false',
  'org.gradle.workers.max': '1',
  'kotlin.compiler.execution.strategy': 'in-process',
};

module.exports = function withAndroidBuildConfig(config) {
  return withGradleProperties(config, (config) => {
    for (const [key, value] of Object.entries(GRADLE_PROPERTIES)) {
      config.modResults = AndroidConfig.BuildProperties.updateAndroidBuildProperty(
        config.modResults,
        key,
        value
      );
    }
    return config;
  });
};
