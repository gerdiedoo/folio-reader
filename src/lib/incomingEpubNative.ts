import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { IncomingEpub } from './incomingEpub';

export interface IncomingInbox {
  next(owner: string): Promise<IncomingEpub | null>;
  prepared(id: string, owner: string, bookId: string, coverUrl: string): Promise<void>;
  acknowledge(id: string, owner: string): Promise<void>;
  notice(): Promise<string | null>;
  addListener(event: 'onIncoming', callback: () => void): { remove(): void };
}
export const incomingInbox = Platform.OS === 'android' ? requireOptionalNativeModule<IncomingInbox>('FolioImports') : null;
