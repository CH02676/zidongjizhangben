import { NativeModule, requireNativeModule } from 'expo';

export type NativeAutoEntryEvent = {
  channel?: 'notification' | 'accessibility' | 'sms';
  packageName: string | null;
  title: string;
  text: string;
  sender?: string | null;
  postedAt: number;
  key: string | null;
};

type AutoEntryModuleEvents = {
  onAutoEntryEvent: (event: NativeAutoEntryEvent) => void;
};

declare class AutoEntryModule extends NativeModule<AutoEntryModuleEvents> {
  getStatus(): { supported: boolean; enabled: boolean };
  drainEvents(): NativeAutoEntryEvent[];
  openNotificationListenerSettings(): boolean;
  isAccessibilityEnabled(): boolean;
  openAccessibilitySettings(): boolean;
}

const AutoEntry = requireNativeModule<AutoEntryModule>('AutoEntry');

export function getAutoEntryStatus(): { supported: boolean; enabled: boolean } {
  return AutoEntry.getStatus();
}

export function drainAutoEntryNativeEvents(): NativeAutoEntryEvent[] {
  return AutoEntry.drainEvents();
}

export function openNotificationListenerSettings(): boolean {
  return AutoEntry.openNotificationListenerSettings();
}

export function isAccessibilityEnabled(): boolean {
  return AutoEntry.isAccessibilityEnabled();
}

export function openAccessibilitySettings(): boolean {
  return AutoEntry.openAccessibilitySettings();
}

export function subscribeAutoEntryNativeEvents(listener: (event: NativeAutoEntryEvent) => void): { remove: () => void } {
  return AutoEntry.addListener('onAutoEntryEvent', listener);
}

export default AutoEntry;
