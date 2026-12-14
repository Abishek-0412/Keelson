import type { Repo } from '../../lib/rulewarden';
import { Field, inputClass } from '../bits';

/** Picks one of the git repos in the project folder. */
export function RepoPicker({ repos, value, onChange }: { repos: Repo[]; value: string; onChange: (path: string) => void }) {
  return (
    <div className="max-w-sm">
      <Field label="Repository" hint="Git repos in this project folder. Each keeps its rules in its own rulewarden.yaml.">
        <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
          {repos.map((r) => (
            <option key={r.path} value={r.path}>
              {r.name}
              {r.hasConfig ? '' : ' (not set up)'}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}
