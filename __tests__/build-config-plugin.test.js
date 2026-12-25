const { applyCmakeJobPools } = require('../plugins/with-android-build-config');

const LF_GRADLE = [
  'android {',
  '    defaultConfig {',
  '        applicationId "com.jishib.app"',
  '    }',
  '}',
].join('\n');

const CRLF_GRADLE = LF_GRADLE.replace(/\n/g, '\r\n');

const ARGS = 'arguments "-DCMAKE_JOB_POOLS=compile=2", "-DCMAKE_JOB_POOL_COMPILE=compile"';

describe('with-android-build-config applyCmakeJobPools', () => {
  const original = process.env.JISHIB_GRADLE_LOW_MEMORY;

  afterEach(() => {
    if (original === undefined) delete process.env.JISHIB_GRADLE_LOW_MEMORY;
    else process.env.JISHIB_GRADLE_LOW_MEMORY = original;
  });

  it('低内存开启时在 defaultConfig 块内注入 CMake job pool 参数（LF）', () => {
    process.env.JISHIB_GRADLE_LOW_MEMORY = '1';
    const out = applyCmakeJobPools(LF_GRADLE);
    expect(out).toContain([
      '    defaultConfig {',
      '    externalNativeBuild {',
      '        cmake {',
      `            ${ARGS}`,
      '        }',
      '    }',
      '        applicationId "com.jishib.app"',
    ].join('\n'));
  });

  it('兼容 CRLF 换行并保留原始缩进', () => {
    process.env.JISHIB_GRADLE_LOW_MEMORY = '1';
    const out = applyCmakeJobPools(CRLF_GRADLE);
    expect(out).toContain([
      '    defaultConfig {',
      '    externalNativeBuild {',
      '        cmake {',
      `            ${ARGS}`,
      '        }',
      '    }',
    ].join('\r\n'));
    expect(out).not.toContain('\r\r');
    expect(out.replace(/\r\n/g, '\n')).toBe(applyCmakeJobPools(LF_GRADLE));
  });

  it('支持 Tab 缩进与无空格的花括号写法', () => {
    process.env.JISHIB_GRADLE_LOW_MEMORY = '1';
    const content = 'android {\n\tdefaultConfig{\n\t\tminSdk 26\n\t}\n}\n';
    const out = applyCmakeJobPools(content);
    expect(out).toContain(`\tdefaultConfig{\n\texternalNativeBuild {\n\t    cmake {\n\t        ${ARGS}\n\t    }\n\t}\n\t\tminSdk 26`);
  });

  it('已包含 CMAKE_JOB_POOLS 时幂等返回', () => {
    process.env.JISHIB_GRADLE_LOW_MEMORY = '1';
    const once = applyCmakeJobPools(LF_GRADLE);
    expect(applyCmakeJobPools(once)).toBe(once);
  });

  it('低内存关闭时不修改内容', () => {
    process.env.JISHIB_GRADLE_LOW_MEMORY = '0';
    expect(applyCmakeJobPools(LF_GRADLE)).toBe(LF_GRADLE);
  });

  it('没有 defaultConfig 块时保持原样', () => {
    process.env.JISHIB_GRADLE_LOW_MEMORY = '1';
    const other = 'android {\n    compileSdkVersion 36\n}\n';
    expect(applyCmakeJobPools(other)).toBe(other);
  });
});
