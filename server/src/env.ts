import type { Live } from './live';

export interface Env {
  BUCKET: R2Bucket;
  LIVE: DurableObjectNamespace<Live>;
  /** Hex SHA-256 of the access token. Absent until the owner configures it. */
  TOKEN_HASH?: string;
}
