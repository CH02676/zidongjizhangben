type MockModuleState = {
  throwOnRequire?: Error;
  getStatus: () => { supported: boolean; enabled: boolean };
};

const mockState: MockModuleState = {
  getStatus: () => ({ supported: false, enabled: false }),
};

jest.mock('../modules/auto-entry', () => {
  if (mockState.throwOnRequire) {
    throw mockState.throwOnRequire;
  }
  return { getAutoEntryStatus: () => mockState.getStatus() };
});

import { readAutoEntryStatus } from '../src/lib/auto-entry';

describe('readAutoEntryStatus', () => {
  beforeEach(() => {
    jest.resetModules();
    mockState.throwOnRequire = undefined;
    mockState.getStatus = jest.fn(() => ({ supported: true, enabled: true }));
  });

  it('模块加载成功时映射 supported/enabled', () => {
    expect(readAutoEntryStatus()).toEqual({ loaded: true, supported: true, enabled: true });
  });

  it('模块加载失败（require 抛错）时返回 loaded: false', () => {
    mockState.throwOnRequire = new Error('native module missing');
    expect(readAutoEntryStatus()).toEqual({ loaded: false, supported: false, enabled: false });
  });

  it('模块已加载但 getAutoEntryStatus 抛错时返回 loaded: true 与 error', () => {
    mockState.getStatus = jest.fn(() => {
      throw new Error('native status failed');
    });
    expect(readAutoEntryStatus()).toEqual({
      loaded: true,
      supported: false,
      enabled: false,
      error: 'native status failed',
    });
  });
});
