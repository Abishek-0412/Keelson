import { LIMITS } from '@throughline/core';
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/dialogs';
import { Button, ErrorText, Field, PageHeader, inputClass } from '../components/bits';
import { errorMessage } from '../lib/format';
import { useProject, useStore } from '../lib/store';
import { ExportButton } from './AppShell';

export function Settings() {
  const { data } = useProject();
  const { mode, renameProject, reloadDemo, wipeProject, importFile, notify } = useStore();
  const [name, setName] = useState(data.project.name);
  const [renameError, setRenameError] = useState('');
  const [importError, setImportError] = useState('');
  const [pendingImport, setPendingImport] = useState<{ name: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<'reload' | 'wipe' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function rename(e: FormEvent) {
    e.preventDefault();
    setRenameError('');
    try {
      await renameProject(name);
      notify('Project renamed');
    } catch (err) {
      setRenameError(errorMessage(err));
    }
  }

  async function chooseFile(e: ChangeEvent<HTMLInputElement>) {
    setImportError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > LIMITS.importMaxBytes) {
      setImportError('That file is over the 2 MB import limit.');
      return;
    }
    setPendingImport({ name: file.name, text: await file.text() });
  }

  return (
    <>
      <PageHeader title="Settings" />

      <section className="mb-6 max-w-xl">
        <h2 className="mb-2 font-semibold">Project</h2>
        <form onSubmit={rename} noValidate className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Name">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </Field>
          </div>
          <Button type="submit" className="mb-3">
            Rename
          </Button>
        </form>
        <ErrorText>{renameError}</ErrorText>
        <p className="text-xs text-muted">Link slug: /p/{data.project.slug} (stays the same after a rename)</p>
      </section>

      <section className="mb-6 max-w-xl">
        <h2 className="mb-2 font-semibold">Storage</h2>
        {mode === 'local' ? (
          <p className="mb-2 text-sm">
            Mode: <strong>Local file</strong>. This page edits <code>{data.project.repoPath ?? 'your repo'}/.throughline/memory.json</code>,
            the same file your agents use through the MCP server. Nothing leaves this computer.
          </p>
        ) : (
          <>
            <p className="mb-2 text-sm">
              Mode: <strong>Browser (IndexedDB)</strong>. Data stays in this browser and is not shared with anyone. The local MCP server
              uses <code>.throughline/memory.json</code> instead.
            </p>
            <p className="rounded-md border border-warn/50 bg-warn/10 p-3 text-sm">
              IndexedDB is plain text on this device. Anyone using this browser profile, or opening DevTools, can read it. Do not use a
              shared computer for private projects, and never store secrets here.
            </p>
          </>
        )}
      </section>

      <section className="mb-6 max-w-xl">
        <h2 className="mb-2 font-semibold">Import and export</h2>
        <div className="flex flex-wrap gap-2">
          <ExportButton />
          <Button onClick={() => fileRef.current?.click()}>Import JSON…</Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={chooseFile}
            aria-label="Import file"
            data-testid="import-input"
          />
          {mode === 'browser' && <Button onClick={() => setConfirm('reload')}>Reload demo data</Button>}
        </div>
        <p className="mt-2 text-xs text-muted">
          Import files are limited to 2 MB and are checked for unknown fields and secrets.
          {mode === 'local' && ' A local import must come from this same project; the old file is kept as memory.json.bak.'}
        </p>
        <div className="mt-2">
          <ErrorText>{importError}</ErrorText>
        </div>
      </section>

      <section className="max-w-xl rounded-xl border border-rejected/50 p-4">
        <h2 className="mb-2 font-semibold text-rejected">Danger zone</h2>
        <p className="mb-3 text-sm">
          Delete every decision, note and history entry in {data.project.name}. Other projects are not touched.
        </p>
        <Button variant="danger" onClick={() => setConfirm('wipe')}>
          Wipe this project's memory
        </Button>
      </section>

      <ConfirmDialog
        open={pendingImport !== null}
        title="Import this file?"
        confirmLabel="Import"
        onClose={() => setPendingImport(null)}
        onConfirm={async () => {
          try {
            const result = await importFile((pendingImport as { text: string }).text);
            notify(`Imported ${result.project.name}`);
          } catch (err) {
            setImportError(errorMessage(err));
          }
        }}
      >
        <p>
          <strong>{pendingImport?.name}</strong> will replace the stored data for its project. A project that does not exist yet is added.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'reload'}
        title="Reload demo data?"
        confirmLabel="Reload"
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          await reloadDemo();
          notify('Harbor API demo data restored');
        }}
      >
        <p>Your changes to the Harbor API demo project will be replaced by the original seed. Other projects are not touched.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'wipe'}
        title="Wipe this project?"
        confirmLabel="Wipe memory"
        danger
        typeToConfirm={data.project.name}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          await wipeProject();
          notify('Project memory wiped');
        }}
      >
        <p>This cannot be undone. Export first if you might need it.</p>
      </ConfirmDialog>
    </>
  );
}
