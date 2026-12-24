/**
 * Whether a host is an ordinary public name. Workers cannot reach private networks, and this also
 * refuses the names and addresses that point to one.
 */
export function isPublicHost(host: string): boolean {
  if (!/^(?=.{4,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/i.test(host)) return false;
  return !/\.(?:localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|onion)$/i.test(host);
}
