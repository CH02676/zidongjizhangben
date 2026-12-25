export type AutoEntryStatus = {
  loaded: boolean;
  supported: boolean;
  enabled: boolean;
  error?: string;
};

export function readAutoEntryStatus(): AutoEntryStatus {
  let mod: {
    getAutoEntryStatus: () => { supported: boolean; enabled: boolean };
  };
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('../../modules/auto-entry');
  } catch {
    return { loaded: false, supported: false, enabled: false };
  }

  try {
    const status = mod.getAutoEntryStatus();
    return { loaded: true, supported: status.supported, enabled: status.enabled };
  } catch (error) {
    return {
      loaded: true,
      supported: false,
      enabled: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
