import Constants from 'expo-constants';

import { SERVER_REQUIRED } from './required';

export { flushSync, requestSync, startAutoSync } from './auto';
export { ensureLocalBook, isTooLarge, uploadBook } from './books';
export { checkServer, normalizeServerUrl, serverFetch } from './client';
export { connectServer, disconnectServer, refreshFromServer, syncNow } from './engine';
export { errorCode, ServerError } from './error';
export { setOpenBook } from './local';
export { loadSyncState } from './state';
export { SERVER_REQUIRED };

/** Editions built without network permission cannot use a server. */
export const SERVER_AVAILABLE = SERVER_REQUIRED || Constants.expoConfig?.extra?.distribution === 'direct';
