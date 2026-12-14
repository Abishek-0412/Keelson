import { Field, inputClass } from '../bits';
import type { FormValues } from './ruleForm';
import type { FieldSpec } from './ruleTypes';

interface Props {
  spec: FieldSpec;
  values: FormValues;
  onChange: (key: string, value: string | string[]) => void;
}

/** Renders one rule setting by its kind: text, one-per-line list, number, choice or checkboxes. */
export function FieldInput({ spec, values, onChange }: Props) {
  const value = values[spec.key] ?? '';
  if (spec.kind === 'checks') {
    const chosen = value as string[];
    return (
      <fieldset className="mb-3 text-sm">
        <legend className="mb-1 font-medium">{spec.label}</legend>
        <div className="flex flex-wrap gap-4">
          {spec.options?.map((o) => (
            <label key={o.value} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={chosen.includes(o.value)}
                onChange={(e) => onChange(spec.key, e.target.checked ? [...chosen, o.value] : chosen.filter((c) => c !== o.value))}
              />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  const common = {
    className: inputClass,
    value: value as string,
    onChange: (e: { target: { value: string } }) => onChange(spec.key, e.target.value),
  };
  return (
    <Field label={spec.label} hint={spec.hint}>
      {spec.kind === 'lines' ? (
        <textarea {...common} className={`${inputClass} h-20 font-mono text-xs`} spellCheck={false} />
      ) : spec.kind === 'select' ? (
        <select {...common}>
          {spec.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type={spec.kind === 'number' ? 'number' : 'text'}
          min={spec.kind === 'number' ? 1 : undefined}
          spellCheck={false}
        />
      )}
    </Field>
  );
}
