import type { RuleType } from '../../lib/rulewarden';

type Kind = 'text' | 'lines' | 'number' | 'select' | 'checks';

/** One form field of a rule type. `lines` is one value per line; `checks` is a set of checkboxes. */
export interface FieldSpec {
  key: string;
  label: string;
  kind: Kind;
  hint?: string;
  options?: Array<{ value: string; label: string }>;
}

const opt = (...values: string[]) => values.map((value) => ({ value, label: value }));

/** What each rule type is called, and the settings it asks for. A new type only adds an entry here. */
export const RULE_TYPES: Record<RuleType, { label: string; fields: FieldSpec[] }> = {
  path: {
    label: 'Protect files',
    fields: [
      { key: 'forbid', label: 'Files that must not change', kind: 'lines', hint: 'Globs, one per line, e.g. db/migrations/**' },
      { key: 'allow_change', label: 'Still allowed', kind: 'checks', options: opt('added', 'modified', 'deleted', 'renamed') },
    ],
  },
  pattern: {
    label: 'Forbid text',
    fields: [
      { key: 'regex', label: 'Patterns', kind: 'lines', hint: 'Regular expressions checked against added lines, one per line' },
      {
        key: 'preset',
        label: 'Or a built-in set',
        kind: 'select',
        options: [{ value: '', label: 'None' }, ...opt('secrets', 'conflict-markers')],
      },
    ],
  },
  import: {
    label: 'Imports',
    fields: [
      { key: 'forbid', label: 'Packages that must not be imported', kind: 'lines', hint: 'One per line, e.g. axios' },
      { key: 'require', label: 'Packages each file must import', kind: 'lines' },
    ],
  },
  call: { label: 'Forbid calls', fields: [{ key: 'forbid', label: 'Calls', kind: 'lines', hint: 'One per line, e.g. console.log' }] },
  filename: {
    label: 'File names',
    fields: [{ key: 'pattern', label: 'Names must match', kind: 'text', hint: 'A regular expression, e.g. ^[a-z0-9-]+\\.ts$' }],
  },
  pair: {
    label: 'Change together',
    fields: [
      { key: 'when', label: 'When a file like this changes', kind: 'text', hint: 'A glob, e.g. src/**/*.ts' },
      {
        key: 'require',
        label: 'This file must change too',
        kind: 'text',
        hint: '{dir}, {name} and {ext} come from the changed file, e.g. {dir}/{name}.test.ts',
      },
    ],
  },
  metric: {
    label: 'Size limit',
    fields: [
      {
        key: 'metric',
        label: 'Measure',
        kind: 'select',
        options: [
          { value: 'lines', label: 'Lines per file' },
          { value: 'complexity', label: 'Complexity per function' },
        ],
      },
      { key: 'max', label: 'Maximum', kind: 'number' },
    ],
  },
  dependency: {
    label: 'Dependencies',
    fields: [
      { key: 'deny', label: 'Packages that must not be added', kind: 'lines' },
      { key: 'allow', label: 'Only these may be added', kind: 'lines', hint: 'Leave empty to allow any package not denied' },
    ],
  },
  commit: {
    label: 'Commit messages',
    fields: [{ key: 'pattern', label: 'Subjects must match', kind: 'text', hint: 'e.g. ^(feat|fix|docs|chore): ' }],
  },
};

/** Fields every rule has, after its type's own. */
export const COMMON_FIELDS: FieldSpec[] = [
  { key: 'message', label: 'Message shown when it is broken', kind: 'text' },
  {
    key: 'severity',
    label: 'Severity',
    kind: 'select',
    options: [
      { value: 'error', label: 'Error: stops the commit' },
      { value: 'warning', label: 'Warning: reported only' },
    ],
  },
  {
    key: 'applies_to',
    label: 'Applies to',
    kind: 'select',
    options: [
      { value: 'everyone', label: 'Everyone' },
      { value: 'agents', label: 'AI agents only' },
    ],
  },
  { key: 'include', label: 'Only these files', kind: 'lines', hint: 'Globs, one per line; empty means all files' },
  { key: 'exclude', label: 'Except these files', kind: 'lines' },
];
