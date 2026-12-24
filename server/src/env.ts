import type { Live } from './live';
import type { Auth } from './oauth/store';

export interface Env {
  BUCKET: R2Bucket;
  LIVE: DurableObjectNamespace<Live>;
  AUTH: DurableObjectNamespace<Auth>;
  /** Hex SHA-256 of the access token. Absent until the owner configures it. */
  TOKEN_HASH?: string;
}
