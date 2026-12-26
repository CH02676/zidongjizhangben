import path from 'path';

interface BabelResult {
  code?: string | null;
}

interface BabelCore {
  transformFileSync(
    filename: string,
    options: Record<string, unknown>,
  ): BabelResult | null;
}

// package.json 中 app.json 开启了 experiments.reactCompiler；Jest 默认不启用 React Compiler，
// 因此这里显式用 Metro 的 caller（supportsReactCompiler: true）编译真实页面源码做回归保护。
const babel = require('@babel/core') as BabelCore;

const ROOT = path.resolve(__dirname, '..');

function compileWithReactCompiler(relPath: string): string {
  const filename = path.join(ROOT, relPath);
  const result = babel.transformFileSync(filename, {
    babelrc: false,
    configFile: false,
    presets: [['babel-preset-expo', {}]],
    caller: {
      name: 'metro',
      supportsReactCompiler: true,
      platform: 'android',
      isDev: false,
      bundler: 'metro',
    },
    filename,
  });
  if (!result?.code) throw new Error(`编译 ${relPath} 未产生输出`);
  return result.code;
}

describe('React Compiler 下的列表刷新依赖', () => {
  it.each([
    ['src/app/(tabs)/index.tsx', 'loadMonthView'],
    ['src/app/accounts.tsx', 'loadAccountsView'],
    ['src/app/categories.tsx', 'loadCategoryTreeView'],
    ['src/app/(tabs)/stats.tsx', 'loadStatsView'],
    ['src/app/stats-detail.tsx', 'loadStatsDetailView'],
    ['src/app/(tabs)/budget.tsx', 'loadBudgetView'],
    ['src/app/pending.tsx', 'loadPendingView'],
    ['src/app/auto-entry.tsx', 'loadAutoEntryView'],
    ['src/app/auto-rules.tsx', 'loadAutoRulesView'],
    ['src/app/auto-entry-guide.tsx', 'loadAutoEntryGuideView'],
    ['src/app/recurring.tsx', 'loadRecurringView'],
  ])('%s 的 memo 缓存条件包含 revision', (relPath, loader) => {
    const code = compileWithReactCompiler(relPath);
    // 确认 React Compiler 确实生效
    expect(code).toContain('react/compiler-runtime');

    const match = code.match(new RegExp('if\\(([^)]*)\\)\\{[^}]*\\b' + loader + '\\('));
    expect(match).not.toBeNull();
    const condition = match![1];
    expect(condition).toContain('!==db');
    expect(condition).toContain('!==revision');
  });

  it('导出与 CSV 导入页可通过 React Compiler 编译', () => {
    for (const relPath of ['src/app/export.tsx', 'src/app/csv-import.tsx']) {
      const code = compileWithReactCompiler(relPath);
      expect(code).toContain('react/compiler-runtime');
    }
  });

  it('普通构建（未开启 React Compiler）不生成 memo 缓存', () => {
    const filename = path.join(ROOT, 'src/app/accounts.tsx');
    const result = babel.transformFileSync(filename, {
      babelrc: false,
      configFile: false,
      presets: [['babel-preset-expo', {}]],
      caller: { name: 'metro', platform: 'android', isDev: false, bundler: 'metro' },
      filename,
    });
    expect(result?.code ?? '').not.toContain('react/compiler-runtime');
  });
});
