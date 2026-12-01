import { spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ThroughlineError } from '@throughline/core';
import { type ServerSpec, type ServersHome, loadConfig, loadSecrets, resolve, secretsFile } from './config.js';

export interface Resolved {
  spec: ServerSpec;
  /** Values with every placeholder filled in. Never log these. */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

/** Loads one server from servers.json and fills its placeholders, or explains what is missing. */
export async function resolveServer(home: ServersHome, name: string, env: NodeJS.ProcessEnv = process.env): Promise<Resolved> {
  const { config } = await loadConfig(home);
  const spec = config.servers[name];
  if (!spec) throw new ThroughlineError('NOT_FOUND', `No server named "${name}" in servers.json`);
  if (!spec.enabled) throw new ThroughlineError('VALIDATION', `Server "${name}" is turned off in servers.json`);
  const secrets = await loadSecrets(home);
  const missing = new Set<string>();
  const fill = (v: string) => resolve(v, env, secrets, missing);
  const out: Resolved =
    spec.transport === 'stdio'
      ? {
          spec,
          command: fill(spec.command),
          args: spec.args.map(fill),
          env: Object.fromEntries(Object.entries(spec.env).map(([k, v]) => [k, fill(v)])),
        }
      : { spec, url: fill(spec.url), headers: Object.fromEntries(Object.entries(spec.headers).map(([k, v]) => [k, fill(v)])) };
  if (missing.size > 0) {
    throw new ThroughlineError(
      'VALIDATION',
      `Server "${name}" needs ${[...missing].join(', ')}. Add ${missing.size > 1 ? 'them' : 'it'} to ${secretsFile(home)} or the agent's environment.`,
    );
  }
  return out;
}

export interface RunIo {
  stdin: Readable;
  stdout: Writable;
  env?: NodeJS.ProcessEnv;
}

/**
 * Starts a local server as a child process sharing this process's stdio.
 * Resolves with its exit code; signals sent to the launcher are passed on.
 */
export function runStdio(r: Resolved, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  return new Promise((done, fail) => {
    const child = spawn(r.command as string, r.args ?? [], { stdio: 'inherit', env: { ...env, ...r.env } });
    const forward = (sig: NodeJS.Signals) => () => child.kill(sig);
    const handlers = (['SIGINT', 'SIGTERM'] as const).map((s) => [s, forward(s)] as const);
    for (const [s, h] of handlers) process.on(s, h);
    const cleanup = () => {
      for (const [s, h] of handlers) process.off(s, h);
    };
    child.once('error', (e) => {
      cleanup();
      fail(new ThroughlineError('VALIDATION', `Could not start "${r.command}": ${(e as NodeJS.ErrnoException).code ?? e.message}`));
    });
    child.once('exit', (code, signal) => {
      cleanup();
      done(code ?? (signal ? 1 : 0));
    });
  });
}

/**
 * Relays MCP messages between the agent (stdio) and a remote server
 * (Streamable HTTP), adding the resolved headers to every request so API
 * keys never appear in the agent's config. Resolves when either side closes.
 */
export async function runBridge(r: Resolved, io: RunIo): Promise<void> {
  const local = new StdioServerTransport(io.stdin, io.stdout);
  const remote = new StreamableHTTPClientTransport(new URL(r.url as string), { requestInit: { headers: r.headers ?? {} } });
  let closed = false;
  const finished = new Promise<void>((done) => {
    const close = () => {
      if (closed) return;
      closed = true;
      void Promise.allSettled([local.close(), remote.close()]).then(() => done());
    };
    local.onclose = close;
    remote.onclose = close;
    // The agent closing the pipe is the normal way a stdio server is stopped.
    io.stdin.once('end', close);
    // Closing aborts the remote's open stream; only errors while running are worth reporting.
    const report = (side: string) => (e: Error) => !closed && process.stderr.write(`[throughline] ${side}: ${e.message}\n`);
    remote.onerror = report('remote');
    local.onerror = report('local');
    local.onmessage = (m) => {
      remote.send(m).catch((e: Error) => {
        // The transport already logged it via onerror; tell the agent its request failed instead of leaving it waiting.
        if ('id' in m && 'method' in m) {
          void local.send({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: `Remote server error: ${e.message}` } });
        }
      });
    };
    remote.onmessage = (m) => void local.send(m);
  });
  await remote.start();
  await local.start();
  await finished;
}
