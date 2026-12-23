import type { ServerErrorCode } from './types';

export class ServerError extends Error {
  constructor(readonly code: ServerErrorCode, message: string = code) {
    super(message);
    this.name = 'ServerError';
  }
}

export const errorCode = (error: unknown): ServerErrorCode | undefined => (error instanceof ServerError ? error.code : undefined);

const BY_STATUS: Record<number, ServerErrorCode> = {
  400: 'invalid', 401: 'unauthorized', 404: 'not_found', 405: 'method_not_allowed', 412: 'conflict', 413: 'too_large', 503: 'not_configured',
};

export const codeForStatus = (status: number): ServerErrorCode => BY_STATUS[status] ?? 'upstream';
