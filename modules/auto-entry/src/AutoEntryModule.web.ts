import { registerWebModule, NativeModule } from 'expo';

// AutoEntryModule is not available on the web platform.
class AutoEntryModule extends NativeModule<{}> {}

export default registerWebModule(AutoEntryModule, 'AutoEntryModule');
