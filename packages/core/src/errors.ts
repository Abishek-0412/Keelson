export const ERROR_CODES = ['VALIDATION', 'NOT_FOUND', 'STATUS_FORBIDDEN', 'SECRET_BLOCKED', 'LIMIT', 'STORAGE'] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * The only error type the core throws on purpose. Messages never echo
 * rejected input, so they are safe to return to an agent or log.
 */
export class KeelsonError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'KeelsonError';
    this.code = code;
  }
}

export function isKeelsonError(e: unknown): e is KeelsonError {
  return e instanceof KeelsonError;
}
