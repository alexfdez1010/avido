import * as SecureStore from 'expo-secure-store';

/** Encrypted with a key of the Android Keystore. There is no unencrypted fallback. */
const KEY = 'avido.token';

export async function getToken(): Promise<string | undefined> {
  try {
    return (await SecureStore.getItemAsync(KEY)) || undefined;
  } catch {
    // The key is gone, for instance after restoring a system backup: connect again.
    return undefined;
  }
}

export async function setToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(KEY, token);
}

export async function clearToken(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}
