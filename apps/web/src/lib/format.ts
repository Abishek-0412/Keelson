import type { Decision, MemoryEvent, ProjectData } from '@throughline/core';

const dateFmt = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });
const dateTimeFmt = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

export const formatDate = (iso: string) => dateFmt.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeFmt.format(new Date(iso));

/** "auth, API  jwt" → ["auth", "api", "jwt"]. Validation of the result happens in the core schema. */
export function parseTags(input: string): string[] {
  return [
    ...new Set(
      input
        .split(/[\s,]+/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

export function decisionAsMarkdown(d: Decision): string {
  const lines = [`## ${d.title}`, '', `- Status: ${d.status}`, `- Id: ${d.id}`];
  if (d.tags.length) lines.push(`- Tags: ${d.tags.join(', ')}`);
  lines.push(`- Source: ${d.source}`, `- Updated: ${d.updatedAt}`, '', d.body);
  if (d.rejectedReason) lines.push('', `Rejected because: ${d.rejectedReason}`);
  return lines.join('\n');
}

export function exportFileName(data: ProjectData): string {
  return `throughline-${data.project.slug}.json`;
}

export function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong';
}

/**
 * Agent forget requests a human has not acted on yet: the newest
 * forget_requested event per card, when the card is still not forgotten
 * and nothing was forgotten or restored after the request.
 */
export function pendingForgetRequests(data: ProjectData): Map<string, MemoryEvent> {
  const out = new Map<string, MemoryEvent>();
  const sorted = [...data.events].sort((a, b) => a.at.localeCompare(b.at));
  for (const e of sorted) {
    if (!e.decisionId) continue;
    if (e.type === 'forget_requested') out.set(e.decisionId, e);
    if (e.type === 'forgotten' || e.type === 'restored') out.delete(e.decisionId);
  }
  for (const id of out.keys()) {
    const d = data.decisions.find((x) => x.id === id);
    if (!d || d.forgottenAt) out.delete(id);
  }
  return out;
}
