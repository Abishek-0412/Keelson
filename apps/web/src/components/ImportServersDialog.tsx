import { type FormEvent, useState } from 'react';
import { errorMessage } from '../lib/format';
import { type ImportResult, type ImportedServer, parseImport } from '../lib/mcpjson';
import { summary } from '../lib/servers';
import { Dialog } from './Dialog';
import { Button, ErrorText, Field, inputClass } from './bits';

// biome-ignore lint/suspicious/noTemplateCurlyInString: the placeholder syntax shown to the user
const PLACEHOLDER = '${NAME}';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Names already in the list; importing one replaces it. */
  existing: string[];
  /** Secret names already in secrets.env; never reused. */
  secretNames: string[];
  onImport: (servers: ImportedServer[]) => Promise<void>;
}

export function ImportServersDialog({ open, onClose, existing, secretNames, onImport }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Import MCP servers" wide>
      <ImportForm onClose={onClose} existing={existing} secretNames={secretNames} onImport={onImport} />
    </Dialog>
  );
}

function ImportForm({ onClose, existing, secretNames, onImport }: Omit<Props, 'open'>) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function preview(e: FormEvent) {
    e.preventDefault();
    try {
      const r = parseImport(text, secretNames);
      if (r.servers.length === 0) throw new Error('No servers could be read from this file.');
      setResult(r);
      setChosen(new Set(r.servers.map((s) => s.name)));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function confirm() {
    if (!result) return;
    setBusy(true);
    try {
      await onImport(result.servers.filter((s) => chosen.has(s.name)));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!result) {
    return (
      <form onSubmit={preview} noValidate>
        <p className="mb-4 text-sm text-muted">
          Choose an <code>.mcp.json</code> from Claude Code, Cursor or Claude Desktop, a VS Code <code>mcp.json</code>, or a file exported
          from Keelson. You can also paste its contents.
        </p>
        <ErrorText>{error}</ErrorText>
        <Field label="File">
          <input
            type="file"
            accept=".json,application/json"
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:font-medium"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setText(await file.text());
            }}
          />
        </Field>
        <Field label="Or paste JSON">
          <textarea
            className={`${inputClass} h-40 font-mono text-xs`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'{ "mcpServers": { … } }'}
            spellCheck={false}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!text.trim()}>
            Preview
          </Button>
        </div>
      </form>
    );
  }

  const selected = result.servers.filter((s) => chosen.has(s.name));
  const moved = selected.flatMap((s) => Object.keys(s.secrets));
  return (
    <div>
      <ErrorText>{error}</ErrorText>
      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-medium">Servers to import</legend>
        <ul className="max-h-80 space-y-2 overflow-y-auto">
          {result.servers.map((s) => {
            const secrets = Object.keys(s.secrets);
            return (
              <li key={s.name}>
                <label className="flex cursor-pointer gap-3 rounded-xl border border-border p-3 has-checked:border-accent/50 has-checked:bg-accent/5">
                  <input
                    type="checkbox"
                    className="mt-1 accent-accent"
                    checked={chosen.has(s.name)}
                    onChange={(e) => {
                      const next = new Set(chosen);
                      if (e.target.checked) next.add(s.name);
                      else next.delete(s.name);
                      setChosen(next);
                    }}
                  />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {s.name}
                      {existing.includes(s.name) && (
                        <span className="rounded-full bg-proposed/15 px-2 text-xs font-medium text-proposed">replaces existing</span>
                      )}
                    </span>
                    <code className="block truncate text-xs text-muted">{summary(s.spec)}</code>
                    {secrets.length > 0 && <span className="text-xs text-muted">Secrets moved to secrets.env: {secrets.join(', ')}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {result.skipped.length > 0 && (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm">
          <p className="font-medium">Not imported</p>
          <ul className="list-disc pl-5 text-muted">
            {result.skipped.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {moved.length > 0 && (
        <p className="mb-4 text-sm text-muted">
          Secret values are saved in <code>secrets.env</code>, which only your user account can read. The server list keeps{' '}
          <code>{PLACEHOLDER}</code> placeholders, so it is safe to share.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={() => setResult(null)}>Back</Button>
        <Button variant="primary" disabled={selected.length === 0 || busy} onClick={confirm}>
          {busy ? 'Importing…' : `Import ${selected.length} server${selected.length === 1 ? '' : 's'}`}
        </Button>
      </div>
    </div>
  );
}
