import type { z } from 'zod';
import type { StorageAdapter } from './adapter.js';
import { ThroughlineError } from './errors.js';
import { newId } from './ids.js';
import {
  type Actor,
  type ArchitectureNote,
  type Decision,
  type EventType,
  type Flag,
  type ProjectData,
  type Section,
  type Status,
  EditInput,
  ForgetInput,
  LIMITS,
  ListDecisionsInput,
  NoteInput,
  ProjectData as ProjectDataSchema,
  RecallInput,
  RejectInput,
  RememberInput,
  SECTIONS,
  SupersedeInput,
} from './schemas.js';
import { scanText } from './secrets.js';
import { score, snippet, termsHit, tokenize } from './search.js';

export interface MemoryOptions {
  now?: () => Date;
  /**
   * Days a decision may go without being changed or recalled before
   * `expireInactive` deletes it for good. Pinned decisions are kept.
   * Unset: nothing expires and recall is not tracked.
   */
  retentionDays?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Recall marks a decision as used at most this often, so reads rarely write. */
const TOUCH_MS = 60 * 60 * 1000;

/** A human may save past a blocked secret match only with a written reason. */
export interface WriteOptions {
  secretOverrideReason?: string;
}

export interface RecallItem {
  id: string;
  kind: 'decision' | 'note';
  title: string;
  status: Status | null;
  pinned: boolean;
  tags: string[];
  quote: string;
  path: string;
  score: number;
}

export interface DecisionSummary {
  id: string;
  title: string;
  status: Status;
  tags: string[];
  source: Actor;
  pinned: boolean;
  forgotten: boolean;
  updatedAt: string;
}

export type ForgetResult = { outcome: 'forgotten' } | { outcome: 'requested' };

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const where = r.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
      .join('; ');
    throw new ThroughlineError('VALIDATION', `Invalid input (${where})`);
  }
  return r.data;
}

function requireHuman(actor: Actor, action: string): void {
  if (actor !== 'human') throw new ThroughlineError('STATUS_FORBIDDEN', `Only a human can ${action}`);
}

/**
 * The domain service. The web app, the MCP tools and tests all go through
 * these methods, so the approval gate and secret rules hold everywhere.
 */
export class Memory {
  private readonly now: () => Date;
  private readonly retentionDays: number | undefined;

  constructor(
    private readonly store: StorageAdapter,
    opts: MemoryOptions = {},
  ) {
    this.now = opts.now ?? (() => new Date());
    this.retentionDays = opts.retentionDays;
  }

  private ts(): string {
    return this.now().toISOString();
  }

  // ---------- helpers ----------

  private find(data: ProjectData, id: string): Decision {
    const d = data.decisions.find((x) => x.id === id);
    if (!d) throw new ThroughlineError('NOT_FOUND', 'No decision with that id in this project');
    return d;
  }

  private event(data: ProjectData, type: EventType, decisionId: string | null, actor: Actor, detail = ''): void {
    data.events.push({ id: newId('evt'), projectId: data.project.id, type, decisionId, at: this.ts(), actor, detail });
  }

  private revision(data: ProjectData, d: Decision, actor: Actor, summary: string): void {
    data.revisions.push({
      id: newId('rev'),
      decisionId: d.id,
      at: this.ts(),
      actor,
      summary,
      previousStatus: d.status,
      previousTitle: d.title,
      previousBody: d.body,
    });
  }

  /** Runs the scanner; throws on blocked secrets unless a human gave an override reason. */
  private screen(actor: Actor, parts: string[], opts: WriteOptions): Flag[] {
    const scan = scanText(...parts);
    if (scan.blocked.length > 0) {
      const override = opts.secretOverrideReason?.trim();
      if (actor !== 'human' || !override) {
        throw new ThroughlineError(
          'SECRET_BLOCKED',
          `Looks like a secret (${scan.blocked.join(', ')}). Do not store secrets in Throughline.`,
        );
      }
    }
    const flags: Flag[] = [];
    if (scan.warned.length > 0 || scan.blocked.length > 0) flags.push('secret_warning');
    if (scan.injection) flags.push('injection_warning');
    return flags;
  }

  private screenReason(reason: string): void {
    if (scanText(reason).blocked.length > 0) {
      throw new ThroughlineError('SECRET_BLOCKED', 'The reason looks like it contains a secret');
    }
  }

  private checkCapacity(data: ProjectData): void {
    if (data.decisions.length >= LIMITS.decisionsPerProject) {
      throw new ThroughlineError('LIMIT', `A project holds at most ${LIMITS.decisionsPerProject} decisions`);
    }
  }

  private pathFor(data: ProjectData, id: string): string {
    return `/p/${data.project.slug}/d/${id}`;
  }

  // ---------- writes ----------

  async remember(actor: Actor, input: RememberInput, opts: WriteOptions = {}): Promise<Decision> {
    const v = parse(RememberInput, input);
    if (actor === 'agent' && v.status && v.status !== 'proposed') {
      throw new ThroughlineError('STATUS_FORBIDDEN', 'Agents can only create proposed decisions');
    }
    const status: Status = actor === 'agent' ? 'proposed' : (v.status ?? 'accepted');
    const flags = this.screen(actor, [v.title, v.body, ...v.tags], opts);
    return this.store.transact((data) => {
      this.checkCapacity(data);
      const at = this.ts();
      const d: Decision = {
        id: newId('dec'),
        projectId: data.project.id,
        title: v.title,
        body: v.body,
        status,
        tags: v.tags,
        source: actor,
        pinned: false,
        flags,
        successorId: null,
        predecessorId: null,
        relatedDecisionIds: [],
        rejectedReason: null,
        forgottenAt: null,
        forgottenReason: null,
        lastUsedAt: null,
        createdAt: at,
        updatedAt: at,
      };
      data.decisions.push(d);
      this.event(data, 'created', d.id, actor, status);
      if (flags.includes('secret_warning') && opts.secretOverrideReason) {
        this.event(data, 'edited', d.id, actor, 'secret warning overridden by a human');
      }
      return d;
    });
  }

  async accept(actor: Actor, id: string): Promise<Decision> {
    requireHuman(actor, 'accept a decision');
    return this.store.transact((data) => {
      const d = this.find(data, id);
      if (d.forgottenAt) throw new ThroughlineError('STATUS_FORBIDDEN', 'Restore this decision before accepting it');
      if (d.status !== 'proposed') throw new ThroughlineError('STATUS_FORBIDDEN', 'Only proposed decisions can be accepted');
      this.revision(data, d, actor, 'accepted');
      d.status = 'accepted';
      d.updatedAt = this.ts();
      this.event(data, 'accepted', d.id, actor);
      // An accepted successor retires its predecessor (deferred agent supersede, gap G5).
      if (d.predecessorId) {
        const old = data.decisions.find((x) => x.id === d.predecessorId);
        if (old && old.status === 'accepted') {
          this.revision(data, old, actor, `superseded by ${d.id}`);
          old.status = 'superseded';
          old.successorId = d.id;
          old.updatedAt = this.ts();
          this.event(data, 'superseded', old.id, actor, `by ${d.id}`);
        }
      }
      return d;
    });
  }

  async reject(actor: Actor, input: { id: string; reason: string }): Promise<Decision> {
    requireHuman(actor, 'reject a decision');
    const v = parse(RejectInput, input);
    this.screenReason(v.reason);
    return this.store.transact((data) => {
      const d = this.find(data, v.id);
      if (d.status !== 'proposed') throw new ThroughlineError('STATUS_FORBIDDEN', 'Only proposed decisions can be rejected');
      this.revision(data, d, actor, 'rejected');
      d.status = 'rejected';
      d.rejectedReason = v.reason;
      d.updatedAt = this.ts();
      this.event(data, 'rejected', d.id, actor, v.reason);
      return d;
    });
  }

  /**
   * Human: the successor is accepted and the old card is superseded now.
   * Agent: the successor is proposed; the old card changes only when a human accepts it.
   */
  async supersede(actor: Actor, input: SupersedeInput, opts: WriteOptions = {}): Promise<Decision> {
    const v = parse(SupersedeInput, input);
    const flags = this.screen(actor, [v.title, v.body, ...(v.tags ?? [])], opts);
    return this.store.transact((data) => {
      const old = this.find(data, v.oldId);
      if (old.status !== 'accepted' || old.forgottenAt) {
        throw new ThroughlineError('STATUS_FORBIDDEN', 'Only an accepted decision can be superseded');
      }
      if (data.decisions.some((x) => x.predecessorId === old.id && x.status === 'proposed')) {
        throw new ThroughlineError('STATUS_FORBIDDEN', 'A proposed successor for this decision is already waiting');
      }
      this.checkCapacity(data);
      const at = this.ts();
      const next: Decision = {
        id: newId('dec'),
        projectId: data.project.id,
        title: v.title,
        body: v.body,
        status: actor === 'human' ? 'accepted' : 'proposed',
        tags: v.tags ?? old.tags,
        source: actor,
        pinned: false,
        flags,
        successorId: null,
        predecessorId: old.id,
        relatedDecisionIds: [],
        rejectedReason: null,
        forgottenAt: null,
        forgottenReason: null,
        lastUsedAt: null,
        createdAt: at,
        updatedAt: at,
      };
      data.decisions.push(next);
      this.event(data, 'created', next.id, actor, `successor of ${old.id}`);
      if (actor === 'human') {
        this.revision(data, old, actor, `superseded by ${next.id}`);
        old.status = 'superseded';
        old.successorId = next.id;
        old.updatedAt = at;
        this.event(data, 'superseded', old.id, actor, `by ${next.id}`);
      }
      return next;
    });
  }

  /** Human: soft delete now. Agent: only records a request a human must confirm (gap G5). */
  async forget(actor: Actor, input: { id: string; reason: string }): Promise<ForgetResult> {
    const v = parse(ForgetInput, input);
    this.screenReason(v.reason);
    return this.store.transact((data): ForgetResult => {
      const d = this.find(data, v.id);
      if (d.forgottenAt) throw new ThroughlineError('STATUS_FORBIDDEN', 'This decision is already forgotten');
      if (actor === 'agent') {
        this.event(data, 'forget_requested', d.id, actor, v.reason);
        return { outcome: 'requested' };
      }
      this.revision(data, d, actor, 'forgotten');
      d.forgottenAt = this.ts();
      d.forgottenReason = v.reason;
      d.pinned = false;
      d.updatedAt = d.forgottenAt;
      this.event(data, 'forgotten', d.id, actor, v.reason);
      return { outcome: 'forgotten' };
    });
  }

  async restore(actor: Actor, id: string): Promise<Decision> {
    requireHuman(actor, 'restore a decision');
    return this.store.transact((data) => {
      const d = this.find(data, id);
      if (!d.forgottenAt) throw new ThroughlineError('STATUS_FORBIDDEN', 'This decision is not forgotten');
      d.forgottenAt = null;
      d.forgottenReason = null;
      d.updatedAt = this.ts();
      this.event(data, 'restored', d.id, actor);
      return d;
    });
  }

  async setPinned(actor: Actor, id: string, pinned: boolean): Promise<Decision> {
    requireHuman(actor, 'pin a decision');
    return this.store.transact((data) => {
      const d = this.find(data, id);
      if (d.forgottenAt && pinned) throw new ThroughlineError('STATUS_FORBIDDEN', 'Forgotten decisions cannot be pinned');
      if (d.pinned === pinned) return d;
      d.pinned = pinned;
      d.updatedAt = this.ts();
      this.event(data, pinned ? 'pinned' : 'unpinned', d.id, actor);
      return d;
    });
  }

  async edit(actor: Actor, input: EditInput, opts: WriteOptions = {}): Promise<Decision> {
    requireHuman(actor, 'edit a decision');
    const v = parse(EditInput, input);
    const flags = this.screen(actor, [v.title ?? '', v.body ?? '', ...(v.tags ?? [])], opts);
    return this.store.transact((data) => {
      const d = this.find(data, v.id);
      for (const rid of v.relatedDecisionIds ?? []) {
        if (rid === d.id) throw new ThroughlineError('VALIDATION', 'A decision cannot relate to itself');
        this.find(data, rid);
      }
      const changed = (['title', 'body', 'tags', 'relatedDecisionIds'] as const).filter((k) => v[k] !== undefined);
      if (changed.length === 0) return d;
      this.revision(data, d, actor, `edited ${changed.join(', ')}`);
      if (v.title !== undefined) d.title = v.title;
      if (v.body !== undefined) d.body = v.body;
      if (v.tags !== undefined) d.tags = v.tags;
      if (v.relatedDecisionIds !== undefined) d.relatedDecisionIds = v.relatedDecisionIds;
      d.flags = [...new Set([...d.flags, ...flags])];
      d.updatedAt = this.ts();
      this.event(data, 'edited', d.id, actor, changed.join(', '));
      return d;
    });
  }

  async saveNote(actor: Actor, input: NoteInput, opts: WriteOptions = {}): Promise<ArchitectureNote> {
    requireHuman(actor, 'edit architecture notes');
    const v = parse(NoteInput, input);
    this.screen(actor, [v.title, v.body], opts);
    return this.store.transact((data) => {
      for (const rid of v.linkedDecisionIds) this.find(data, rid);
      const at = this.ts();
      if (v.id) {
        const n = data.architecture_notes.find((x) => x.id === v.id);
        if (!n) throw new ThroughlineError('NOT_FOUND', 'No note with that id in this project');
        Object.assign(n, { section: v.section, title: v.title, body: v.body, linkedDecisionIds: v.linkedDecisionIds, updatedAt: at });
        return n;
      }
      const n: ArchitectureNote = {
        id: newId('note'),
        projectId: data.project.id,
        section: v.section,
        title: v.title,
        body: v.body,
        linkedDecisionIds: v.linkedDecisionIds,
        updatedAt: at,
      };
      data.architecture_notes.push(n);
      return n;
    });
  }

  // ---------- reads ----------

  async get(id: string): Promise<Decision> {
    return this.find(await this.store.read(), id);
  }

  async history(id: string) {
    const data = await this.store.read();
    this.find(data, id);
    return {
      revisions: data.revisions.filter((r) => r.decisionId === id),
      events: data.events.filter((e) => e.decisionId === id),
    };
  }

  /** Decisions only. Forgotten never; rejected and superseded only when asked for by status. */
  async recall(input: RecallInput = {}): Promise<RecallItem[]> {
    const v = parse(RecallInput, input);
    const data = await this.store.read();
    const items = this.rankDecisions(data, v).slice(0, v.limit);
    await this.markUsed(data, items);
    return items;
  }

  /** Decisions and architecture notes together (Search screen, MCP App). */
  async searchMemory(input: RecallInput = {}): Promise<RecallItem[]> {
    const v = parse(RecallInput, input);
    const data = await this.store.read();
    const terms = tokenize(v.query);
    const now = this.now();
    const notes: RecallItem[] = v.statuses
      ? []
      : data.architecture_notes.flatMap((n) => {
          const hits = termsHit(terms, `${n.title}\n${n.body}\n${n.section}`);
          if (terms.length > 0 && hits === 0) return [];
          if (v.tags?.length) return [];
          return [
            {
              id: n.id,
              kind: 'note' as const,
              title: n.title,
              status: null,
              pinned: false,
              tags: [n.section],
              quote: snippet(n.body, terms),
              path: `/p/${data.project.slug}/architecture#${n.id}`,
              score: 50 + 10 * hits + score({ pinned: false, status: 'proposed', updatedAt: n.updatedAt }, 0, now),
            },
          ];
        });
    const items = [...this.rankDecisions(data, v), ...notes]
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
      .slice(0, v.limit);
    await this.markUsed(data, items);
    return items;
  }

  /** Recalled decisions count as active, so a rule agents keep using does not expire. */
  private async markUsed(data: ProjectData, items: RecallItem[]): Promise<void> {
    if (this.retentionDays === undefined) return;
    const now = this.now().getTime();
    const ids = new Set(items.filter((i) => i.kind === 'decision').map((i) => i.id));
    const stale = (d: Decision) => ids.has(d.id) && (!d.lastUsedAt || now - Date.parse(d.lastUsedAt) >= TOUCH_MS);
    if (!data.decisions.some(stale)) return;
    const at = this.ts();
    await this.store.transact((draft) => {
      for (const d of draft.decisions) if (stale(d)) d.lastUsedAt = at;
    });
  }

  /**
   * Permanently deletes every unpinned decision that has not been changed or
   * recalled for `retentionDays`, with its revisions and events, and clears
   * links to it. Records one `expired` event. Returns how many were deleted.
   */
  async expireInactive(): Promise<number> {
    const days = this.retentionDays;
    if (days === undefined) return 0;
    const cutoff = this.now().getTime() - days * DAY_MS;
    const inactive = (d: Decision) => !d.pinned && Math.max(Date.parse(d.updatedAt), d.lastUsedAt ? Date.parse(d.lastUsedAt) : 0) < cutoff;
    if (!(await this.store.read()).decisions.some(inactive)) return 0;
    return this.store.transact((data) => {
      const gone = data.decisions.filter(inactive);
      if (gone.length === 0) return 0;
      const ids = new Set(gone.map((d) => d.id));
      data.decisions = data.decisions.filter((d) => !ids.has(d.id));
      data.revisions = data.revisions.filter((r) => !ids.has(r.decisionId));
      data.events = data.events.filter((e) => !e.decisionId || !ids.has(e.decisionId));
      for (const d of data.decisions) {
        if (d.successorId && ids.has(d.successorId)) d.successorId = null;
        if (d.predecessorId && ids.has(d.predecessorId)) d.predecessorId = null;
        d.relatedDecisionIds = d.relatedDecisionIds.filter((r) => !ids.has(r));
      }
      for (const n of data.architecture_notes) n.linkedDecisionIds = n.linkedDecisionIds.filter((r) => !ids.has(r));
      const titles = gone.map((d) => d.title).join('; ');
      const detail = `${gone.length} inactive for ${days} days: ${titles}`;
      this.event(data, 'expired', null, 'human', detail.length > 600 ? `${detail.slice(0, 599)}…` : detail);
      return gone.length;
    });
  }

  private rankDecisions(data: ProjectData, v: z.output<typeof RecallInput>): RecallItem[] {
    const terms = tokenize(v.query);
    const now = this.now();
    const allowed = new Set<Status>(v.statuses ?? ['accepted', 'proposed']);
    const items: Array<RecallItem & { updatedAt: string }> = [];
    for (const d of data.decisions) {
      if (d.forgottenAt || !allowed.has(d.status)) continue;
      if (v.tags?.length && !v.tags.every((t) => d.tags.includes(t))) continue;
      const hits = termsHit(terms, `${d.title}\n${d.body}\n${d.tags.join(' ')}`);
      if (terms.length > 0 && hits === 0) continue;
      items.push({
        id: d.id,
        kind: 'decision',
        title: d.title,
        status: d.status,
        pinned: d.pinned,
        tags: d.tags,
        quote: snippet(d.body, terms),
        path: this.pathFor(data, d.id),
        score: score(d, hits, now),
        updatedAt: d.updatedAt,
      });
    }
    items.sort((a, b) => b.score - a.score || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return items.map(({ updatedAt: _u, ...rest }) => rest);
  }

  async listDecisions(input: ListDecisionsInput = {}): Promise<DecisionSummary[]> {
    const v = parse(ListDecisionsInput, input);
    const data = await this.store.read();
    return data.decisions
      .filter(
        (d) =>
          (v.includeForgotten || !d.forgottenAt) &&
          (!v.status || d.status === v.status) &&
          (!v.tag || d.tags.includes(v.tag)) &&
          (!v.source || d.source === v.source),
      )
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map((d) => ({
        id: d.id,
        title: d.title,
        status: d.status,
        tags: d.tags,
        source: d.source,
        pinned: d.pinned,
        forgotten: d.forgottenAt !== null,
        updatedAt: d.updatedAt,
      }));
  }

  async getArchitecture(): Promise<Record<Section, ArchitectureNote[]>> {
    const data = await this.store.read();
    const out = Object.fromEntries(SECTIONS.map((s) => [s, [] as ArchitectureNote[]])) as Record<Section, ArchitectureNote[]>;
    for (const n of data.architecture_notes) out[n.section].push(n);
    return out;
  }

  async timeline(filter: { type?: EventType; actor?: Actor } = {}) {
    const data = await this.store.read();
    return data.events
      .filter((e) => (!filter.type || e.type === filter.type) && (!filter.actor || e.actor === filter.actor))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }

  // ---------- import / export ----------

  async exportProject(): Promise<ProjectData> {
    return this.store.read();
  }

  /**
   * Replace this project's memory with an imported file. The file must parse
   * strictly, stay under the size cap, contain no blocked secrets, keep every
   * record on its own project id, and (unless `allowReplace`) match the
   * current project id.
   */
  async importProject(actor: Actor, raw: string, opts: { allowReplace?: boolean } = {}): Promise<ProjectData> {
    requireHuman(actor, 'import a project');
    if (new TextEncoder().encode(raw).length > LIMITS.importMaxBytes) {
      throw new ThroughlineError('LIMIT', `Import files are limited to ${LIMITS.importMaxBytes} bytes`);
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new ThroughlineError('VALIDATION', 'Import file is not valid JSON');
    }
    const incoming = parse(ProjectDataSchema, json);
    const pid = incoming.project.id;
    const foreign =
      incoming.decisions.some((d) => d.projectId !== pid) ||
      incoming.architecture_notes.some((n) => n.projectId !== pid) ||
      incoming.events.some((e) => e.projectId !== pid);
    if (foreign) throw new ThroughlineError('VALIDATION', 'Import file mixes records from another project');
    const ids = new Set(incoming.decisions.map((d) => d.id));
    if (ids.size !== incoming.decisions.length) throw new ThroughlineError('VALIDATION', 'Import file repeats a decision id');
    for (const d of incoming.decisions) {
      if (scanText(d.title, d.body, ...d.tags).blocked.length > 0) {
        throw new ThroughlineError('SECRET_BLOCKED', `Decision ${d.id} looks like it contains a secret`);
      }
    }
    for (const n of incoming.architecture_notes) {
      if (scanText(n.title, n.body).blocked.length > 0) {
        throw new ThroughlineError('SECRET_BLOCKED', `Note ${n.id} looks like it contains a secret`);
      }
    }
    const current = await this.store.read();
    if (current.project.id !== pid && !opts.allowReplace) {
      throw new ThroughlineError('VALIDATION', 'Import file belongs to a different project');
    }
    await this.store.backup?.();
    return this.store.transact((data) => {
      Object.assign(data, structuredClone(incoming));
      this.event(data, 'imported', null, actor, `${incoming.decisions.length} decisions`);
      return data;
    });
  }
}
