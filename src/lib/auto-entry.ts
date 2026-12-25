export type AutoEntryStatus = {
  loaded: boolean;
  supported: boolean;
  enabled: boolean;
};

export function readAutoEntryStatus(): AutoEntryStatus {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../../modules/auto-entry') as {
      getAutoEntryStatus: () => { supported: boolean; enabled: boolean };
    };
    const status = mod.getAutoEntryStatus();
    return { loaded: true, ...status };
  } catch {
    return { loaded: false, supported: false, enabled: false };
  }
}
