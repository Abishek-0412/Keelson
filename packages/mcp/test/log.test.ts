import { afterEach, describe, expect, it, vi } from 'vitest';
import { logError, logInfo } from '../src/log.js';
import { FAKE } from './helpers.js';

const captured = () => {
  const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  return () => spy.mock.calls.map((c) => String(c[0])).join('');
};
afterEach(() => vi.restoreAllMocks());

describe('logging', () => {
  it('writes to stderr only, never stdout (stdout carries the MCP protocol)', () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = captured();
    logInfo('ready');
    logError('ctx', new Error('boom'));
    expect(out).not.toHaveBeenCalled();
    expect(err()).toBe('[throughline] ready\n[throughline] ctx: boom\n');
  });

  it('redacts secrets in messages and errors', () => {
    const err = captured();
    logInfo(`token ${FAKE.githubToken}`);
    logError('ctx', new Error(`key ${FAKE.awsKey}`));
    logError('ctx', `stripe ${FAKE.stripe}`);
    const text = err();
    for (const secret of [FAKE.githubToken, FAKE.awsKey, FAKE.stripe]) expect(text).not.toContain(secret);
    expect(text.match(/\[redacted\]/g)).toHaveLength(3);
  });
});
