export const ERROR_CODES = [
  'VALIDATION',
  'NOT_FOUND',
  'STATUS_FORBIDDEN',
  'SECRET_BLOCKED',
  'LIMIT',
  'STORAGE',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * The only error type the core throws on purpose. Messages never echo
 * rejected input, so they are safe to return to an agent or log.
 */
export class ThroughlineError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'ThroughlineError';
    this.code = code;
  }
}

export function isThroughlineError(e: unknown): e is ThroughlineError {
  return e instanceof ThroughlineError;
}
