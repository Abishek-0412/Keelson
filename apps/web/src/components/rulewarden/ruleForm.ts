import type { Rule, RuleInput, RuleType } from '../../lib/rulewarden';
import { COMMON_FIELDS, RULE_TYPES } from './ruleTypes';

export type FormValues = Record<string, string | string[]>;

/** Form values for a rule (or a blank rule of a type). */
export function toForm(type: RuleType, rule?: Rule): FormValues {
  const values: FormValues = { id: rule?.id ?? '', severity: rule?.severity ?? 'error', applies_to: rule?.applies_to ?? 'everyone' };
  for (const f of [...RULE_TYPES[type].fields, ...COMMON_FIELDS]) {
    const v = rule?.[f.key] ?? values[f.key];
    if (f.kind === 'checks') values[f.key] = Array.isArray(v) ? (v as string[]) : [];
    else if (f.kind === 'lines') values[f.key] = Array.isArray(v) ? (v as string[]).join('\n') : '';
    else values[f.key] = v === undefined ? (f.kind === 'select' ? (f.options?.[0]?.value ?? '') : '') : String(v);
  }
  return values;
}

const lines = (v: string) =>
  v
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** The rule a form describes; empty fields are left out so the server applies its defaults and checks. */
export function fromForm(type: RuleType, values: FormValues, enabled = true): RuleInput {
  const rule: RuleInput = { id: String(values.id).trim(), type, ...(!enabled && { enabled: false }) };
  for (const f of [...RULE_TYPES[type].fields, ...COMMON_FIELDS]) {
    const v = values[f.key];
    const value =
      f.kind === 'checks'
        ? v
        : f.kind === 'lines'
          ? lines(String(v))
          : f.kind === 'number'
            ? String(v).trim()
              ? Number(v)
              : ''
            : String(v).trim();
    if (value === '' || (Array.isArray(value) && value.length === 0)) continue;
    rule[f.key] = value;
  }
  return rule;
}
