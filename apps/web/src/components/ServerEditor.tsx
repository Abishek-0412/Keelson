import { type FormEvent, useState } from 'react';
import { errorMessage } from '../lib/format';
import { AGENTS, type AgentId, type Loaded, type ServerSpec, linesToList, linesToRecord, recordToLines } from '../lib/servers';
import { Dialog } from './Dialog';
import { Button, ErrorText, Field, inputClass } from './bits';

const NAME = /^[a-z][a-z0-9-]{0,31}$/;
const mono = `${inputClass} font-mono`;

export interface EditTarget {
  /** Null when adding a new server. */
  name: string | null;
  spec: ServerSpec | null;
}

interface Props {
  target: EditTarget | null;
  presets: Loaded['presets'];
  takenNames: string[];
  onClose: () => void;
  onSave: (name: string, spec: ServerSpec, previousName: string | null) => Promise<void>;
}

/** Add (preset or custom) or edit one server. The dialog stays open with the server's message if a save is refused. */
export function ServerEditor({ target, presets, takenNames, onClose, onSave }: Props) {
  return (
    <Dialog open={target !== null} onClose={onClose} title={target?.name ? `Edit ${target.name}` : 'Add a server'} wide>
      {target && <EditorBody target={target} presets={presets} takenNames={takenNames} onClose={onClose} onSave={onSave} />}
    </Dialog>
  );
}

function EditorBody({ target, presets, takenNames, onClose, onSave }: Props & { target: EditTarget }) {
  const [picked, setPicked] = useState<{ name: string; spec: ServerSpec } | null>(
    target.spec ? { name: target.name ?? '', spec: target.spec } : null,
  );
  if (!picked) {
    const free = (key: string) => !takenNames.includes(key);
    return (
      <div>
        <p className="mb-3 text-sm text-muted">Start from a common server or describe your own. You can change every field next.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {Object.entries(presets).map(([key, p]) => (
            <li key={key}>
              <button
                type="button"
                disabled={!free(key)}
                onClick={() => setPicked({ name: key, spec: p.spec })}
                className="flex min-h-14 w-full flex-col items-start rounded-lg border border-border bg-bg px-3 py-2 text-left hover:border-accent disabled:opacity-50 disabled:hover:border-border"
              >
                <span className="font-medium">{p.label}</span>
                <span className="text-xs text-muted">{free(key) ? p.spec.description : 'Already in your list'}</span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() =>
                setPicked({
                  name: '',
                  spec: { transport: 'stdio', command: '', args: [], env: {}, enabled: true, agents: AGENTS.map((a) => a.id) },
                })
              }
              className="flex min-h-14 w-full flex-col items-start rounded-lg border border-dashed border-border px-3 py-2 text-left hover:border-accent"
            >
              <span className="font-medium">Custom server</span>
              <span className="text-xs text-muted">Any command or URL</span>
            </button>
          </li>
        </ul>
        <div className="mt-4 flex justify-end">
          <Button onClick={onClose}>Cancel</Button>
        </div>
      </div>
    );
  }
  return <ServerForm initial={picked} previousName={target.name} takenNames={takenNames} onClose={onClose} onSave={onSave} />;
}

function ServerForm({
  initial,
  previousName,
  takenNames,
  onClose,
  onSave,
}: {
  initial: { name: string; spec: ServerSpec };
  previousName: string | null;
  takenNames: string[];
  onClose: () => void;
  onSave: Props['onSave'];
}) {
  const s = initial.spec;
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(s.description ?? '');
  const [transport, setTransport] = useState(s.transport);
  const [command, setCommand] = useState(s.transport === 'stdio' ? s.command : '');
  const [args, setArgs] = useState(s.transport === 'stdio' ? s.args.join('\n') : '');
  const [env, setEnv] = useState(s.transport === 'stdio' ? recordToLines(s.env, '=') : '');
  const [url, setUrl] = useState(s.transport === 'http' ? s.url : '');
  const [headers, setHeaders] = useState(s.transport === 'http' ? recordToLines(s.headers, ': ') : '');
  const [agents, setAgents] = useState<AgentId[]>(s.agents);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function build(): ServerSpec | string {
    if (!NAME.test(name)) return 'Name: use lowercase letters, digits and dashes, starting with a letter (max 32).';
    if (name !== previousName && takenNames.includes(name)) return `There is already a server named ${name}.`;
    const common = { enabled: s.enabled, agents, ...(description.trim() ? { description: description.trim() } : {}) };
    if (transport === 'stdio') {
      if (!command.trim()) return 'Command is required.';
      const parsed = linesToRecord(env, '=');
      if (parsed.error) return `Environment: ${parsed.error}`;
      return { transport, command: command.trim(), args: linesToList(args), env: parsed.record, ...common };
    }
    if (!/^https?:\/\//.test(url.trim())) return 'URL must start with https:// or http://.';
    const parsed = linesToRecord(headers, ':');
    if (parsed.error) return `Headers: ${parsed.error}`;
    return { transport, url: url.trim(), headers: parsed.record, ...common };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const spec = build();
    if (typeof spec === 'string') return setError(spec);
    setBusy(true);
    setError('');
    try {
      await onSave(name, spec, previousName);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const headerLines = linesToRecord(headers, ':').record;
  return (
    <form onSubmit={submit} noValidate>
      <ErrorText>{error}</ErrorText>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label="Name" hint="Lowercase, used as the server's name in every agent.">
          <input className={mono} value={name} onChange={(e) => setName(e.target.value)} maxLength={32} autoFocus spellCheck={false} />
        </Field>
        <Field label="Description (optional)">
          <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </Field>
      </div>

      <fieldset className="mb-3 text-sm">
        <legend className="mb-1 font-medium">Type</legend>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['stdio', 'Local command', 'Runs on this computer (npx, uvx, docker…)'],
              ['http', 'Remote URL', 'A hosted MCP server'],
            ] as const
          ).map(([value, label, hint]) => (
            <label
              key={value}
              className="flex min-h-11 flex-1 cursor-pointer items-start gap-2 rounded-lg border border-border px-3 py-2 has-checked:border-accent has-checked:bg-accent/10"
            >
              <input
                type="radio"
                name="transport"
                value={value}
                checked={transport === value}
                onChange={() => setTransport(value)}
                className="mt-1"
              />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {transport === 'stdio' ? (
        <>
          <Field label="Command">
            <input className={mono} value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" spellCheck={false} />
          </Field>
          <Field label="Arguments" hint="One per line.">
            <textarea className={`${mono} min-h-20`} value={args} onChange={(e) => setArgs(e.target.value)} spellCheck={false} />
          </Field>
          <Field label="Environment" hint="One NAME=value per line.">
            <textarea
              className={`${mono} min-h-16`}
              value={env}
              onChange={(e) => setEnv(e.target.value)}
              placeholder="AWS_REGION=us-east-1"
              spellCheck={false}
            />
          </Field>
        </>
      ) : (
        <>
          <Field label="URL">
            <input
              className={mono}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/mcp"
              spellCheck={false}
            />
          </Field>
          <Field
            label="Headers"
            hint={
              Object.keys(headerLines).length === 0
                ? 'None: each agent connects directly and signs in itself (OAuth) the first time.'
                : 'One Header-Name: value per line. Throughline adds them when an agent starts the server.'
            }
          >
            <textarea
              className={`${mono} min-h-16`}
              value={headers}
              onChange={(e) => setHeaders(e.target.value)}
              placeholder="Api-Key: ${MY_API_KEY}"
              spellCheck={false}
            />
          </Field>
        </>
      )}

      <p className="mb-3 rounded-md border border-border bg-bg p-3 text-xs text-muted">
        <strong className="text-text">Secrets:</strong> write <code>${'{NAME}'}</code> here and put <code>NAME=value</code> in{' '}
        <code>~/.throughline/secrets.env</code> (<code>chmod 600</code>). Values are filled in only when an agent starts the server, so they
        never reach servers.json or any agent's config. Literal keys are refused.
      </p>

      <fieldset className="mb-4 text-sm">
        <legend className="mb-1 font-medium">Use in</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {AGENTS.map((a) => (
            <label key={a.id} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={agents.includes(a.id)}
                onChange={(e) => setAgents(e.target.checked ? [...agents, a.id] : agents.filter((x) => x !== a.id))}
              />
              {a.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : previousName ? 'Save changes' : 'Add server'}
        </Button>
      </div>
    </form>
  );
}
