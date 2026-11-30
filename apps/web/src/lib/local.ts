import {
  ERROR_CODES,
  type ErrorCode,
  type ProjectData,
  ProjectData as ProjectDataSchema,
  type StorageAdapter,
  ThroughlineError,
} from '@throughline/core';

/** Set by `throughline ui` in the page it serves; absent on the hosted demo. */
export function localToken(doc: Document = document): string | null {
  return doc.querySelector<HTMLMetaElement>('meta[name="throughline-local"]')?.content || null;
}

const MAX_ATTEMPTS = 3;

/**
 * Talks to the `throughline ui` server, which owns the memory file. A write
 * reads the latest snapshot and its version, applies the change locally,
 * and sends the whole snapshot back with that version; the server refuses
 * it if the file changed in between (an agent wrote), and we retry.
 */
export class HttpAdapter implements StorageAdapter {
  /** Version of the last snapshot read or written; lets polling skip unchanged data. */
  version: string | null = null;

  constructor(
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await this.fetchImpl(path, {
        ...init,
        headers: { 'x-throughline-token': this.token, 'content-type': 'application/json', ...init.headers },
      });
    } catch {
      throw new ThroughlineError('STORAGE', 'Cannot reach throughline ui. Is it still running?');
    }
    if (res.ok || res.status === 409) return res;
    const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    const code: ErrorCode = ERROR_CODES.includes(body.code as ErrorCode) ? (body.code as ErrorCode) : 'STORAGE';
    throw new ThroughlineError(code, body.message ?? `Request failed (${res.status})`);
  }

  private async snapshot(): Promise<{ version: string; data: ProjectData }> {
    const body = (await (await this.call('/api/project')).json()) as { version: string; data: unknown };
    const parsed = ProjectDataSchema.safeParse(body.data);
    if (!parsed.success) throw new ThroughlineError('STORAGE', 'The memory file is invalid');
    this.version = body.version;
    return { version: body.version, data: parsed.data };
  }

  async read(): Promise<ProjectData> {
    return (await this.snapshot()).data;
  }

  async transact<T>(mutate: (draft: ProjectData) => T): Promise<T> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { version, data } = await this.snapshot();
      const result = mutate(data);
      if (!ProjectDataSchema.safeParse(data).success) throw new ThroughlineError('STORAGE', 'Refusing to write invalid project data');
      const res = await this.call('/api/project', { method: 'PUT', body: JSON.stringify({ version, data }) });
      if (res.status === 409) continue;
      this.version = ((await res.json()) as { version: string }).version;
      return result;
    }
    throw new ThroughlineError('STORAGE', 'The memory file kept changing. Try again.');
  }

  async backup(): Promise<void> {
    await this.call('/api/backup', { method: 'POST' });
  }
}
