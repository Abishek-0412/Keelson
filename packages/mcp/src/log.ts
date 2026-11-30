import { redact } from '@throughline/core';

/**
 * stdout belongs to the MCP protocol, so logs go to stderr. Messages are
 * redacted and never include memory bodies or tool arguments.
 */
export function logError(context: string, e: unknown): void {
  const message = e instanceof Error ? e.message : String(e);
  process.stderr.write(`[throughline] ${context}: ${redact(message)}\n`);
}

export function logInfo(message: string): void {
  process.stderr.write(`[throughline] ${redact(message)}\n`);
}
