/** Images take file URIs directly on native. The web version turns them into object URLs. */
export function useFileUrl(uri: string | undefined): string | undefined {
  return uri;
}
