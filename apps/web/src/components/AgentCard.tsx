import { type AgentPlan, conflictCount, pendingCount } from '../lib/servers';

type Tone = 'ok' | 'pending' | 'off' | 'error';

/** Status is always icon + words, never colour alone. */
export function StatusIcon({ tone }: { tone: Tone }) {
  const path = {
    ok: 'M3.5 8.5l3 3 6-7',
    pending: 'M8 4.5v4l2.5 1.5',
    off: 'M4 8h8',
    error: 'M8 4v5M8 11.5v.5',
  }[tone];
  const color = { ok: 'text-accepted', pending: 'text-proposed', off: 'text-muted', error: 'text-rejected' }[tone];
  return (
    <svg viewBox="0 0 16 16" className={`size-4 shrink-0 ${color}`} aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.25" opacity={tone === 'off' ? 0.6 : 0.35} />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function agentStatus(p: AgentPlan): { tone: Tone; text: string } {
  if (p.status === 'not-installed') return { tone: 'off', text: 'Not found on this computer' };
  if (p.status === 'unreadable') return { tone: 'error', text: "Can't read its config" };
  const pending = pendingCount(p);
  const skipped = conflictCount(p);
  const parts = [pending ? `${pending} ${pending === 1 ? 'change' : 'changes'} to write` : 'In sync'];
  if (skipped) parts.push(`${skipped} skipped`);
  return { tone: pending ? 'pending' : skipped ? 'error' : 'ok', text: parts.join(' · ') };
}

export function AgentCard({ plan }: { plan: AgentPlan }) {
  const s = agentStatus(plan);
  return (
    <li className="min-w-0 rounded-xl border border-border bg-surface p-3" data-testid={`agent-${plan.id}`}>
      <p className="font-semibold">{plan.label}</p>
      <p className="mt-1 flex items-center gap-1.5 text-sm">
        <StatusIcon tone={s.tone} />
        {s.text}
      </p>
      <p className="mt-1 truncate font-mono text-xs text-muted" title={plan.file}>
        {plan.file}
      </p>
    </li>
  );
}
