import { NativeModule, requireNativeModule } from 'expo';

declare class AutoEntryModule extends NativeModule {
  getStatus(): { supported: boolean; enabled: boolean };
}

const AutoEntry = requireNativeModule<AutoEntryModule>('AutoEntry');

export function getAutoEntryStatus(): { supported: boolean; enabled: boolean } {
  return AutoEntry.getStatus();
}

export default AutoEntry;
