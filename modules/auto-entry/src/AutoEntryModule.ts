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
  getStatus(): { supported: boolean; enabled: boolean; connected?: boolean };
  drainEvents(): NativeAutoEntryEvent[];
  openNotificationListenerSettings(): boolean;
  isAccessibilityEnabled(): boolean;
  isAccessibilityConnected(): boolean;
  openAccessibilitySettings(): boolean;
  hasSmsPermission(): boolean;
  startKeepAlive(): boolean;
  isKeepAliveRunning(): boolean;
  isIgnoringBatteryOptimizations(): boolean;
  openBatteryOptimizationSettings(): boolean;
  openAutoStartSettings(): boolean;
}

const AutoEntry = requireNativeModule<AutoEntryModule>('AutoEntry');

export function getAutoEntryStatus(): { supported: boolean; enabled: boolean; connected?: boolean } {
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

export function isAccessibilityConnected(): boolean {
  return AutoEntry.isAccessibilityConnected();
}

export function openAccessibilitySettings(): boolean {
  return AutoEntry.openAccessibilitySettings();
}

export function hasSmsPermission(): boolean {
  return AutoEntry.hasSmsPermission();
}

export function startKeepAlive(): boolean {
  return AutoEntry.startKeepAlive();
}

export function isKeepAliveRunning(): boolean {
  return AutoEntry.isKeepAliveRunning();
}

export function isIgnoringBatteryOptimizations(): boolean {
  return AutoEntry.isIgnoringBatteryOptimizations();
}

export function openBatteryOptimizationSettings(): boolean {
  return AutoEntry.openBatteryOptimizationSettings();
}

export function openAutoStartSettings(): boolean {
  return AutoEntry.openAutoStartSettings();
}

export function subscribeAutoEntryNativeEvents(listener: (event: NativeAutoEntryEvent) => void): { remove: () => void } {
  return AutoEntry.addListener('onAutoEntryEvent', listener);
}

export default AutoEntry;
