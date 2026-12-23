import { addNetworkStateListener, type NetworkState } from 'expo-network';

const network = (state: NetworkState) => (state.isInternetReachable ? state.type : undefined);

/** Calls `listener` when the internet comes back or arrives through another network, and once at start. */
export function onOnline(listener: () => void): () => void {
  let current: ReturnType<typeof network>;
  const subscription = addNetworkStateListener((state) => {
    const next = network(state);
    const changed = next !== undefined && next !== current;
    current = next;
    if (changed) listener();
  });
  return () => subscription.remove();
}
