import { z } from 'zod';

/** Limits from the build spec ("Tool contracts and limits"). */
export const LIMITS = {
  titleMax: 200,
  bodyMaxBytes: 8 * 1024,
  tagsMax: 10,
  tagMax: 32,
  reasonMax: 500,
  recallDefault: 5,
  recallMax: 20,
  importMaxBytes: 2 * 1024 * 1024,
  decisionsPerProject: 1000,
  noteTitleMax: 200,
} as const;

export const SCHEMA_VERSION = 1;

export const STATUSES = ['proposed', 'accepted', 'superseded', 'rejected'] as const;
export const ACTORS = ['human', 'agent'] as const;
export const SECTIONS = ['stack', 'convention', 'constraint', 'other'] as const;
export const FLAGS = ['secret_warning', 'injection_warning'] as const;
export const EVENT_TYPES = [
  'created',
  'edited',
  'accepted',
  'rejected',
  'superseded',
  'forgotten',
  'forget_requested',
  'restored',
  'pinned',
  'unpinned',
  'imported',
  'expired',
] as const;

export const Status = z.enum(STATUSES);
export const Actor = z.enum(ACTORS);
export const Section = z.enum(SECTIONS);
export const Flag = z.enum(FLAGS);
export const EventType = z.enum(EVENT_TYPES);

export type Status = z.infer<typeof Status>;
export type Actor = z.infer<typeof Actor>;
export type Section = z.infer<typeof Section>;
export type Flag = z.infer<typeof Flag>;
export type EventType = z.infer<typeof EventType>;

const utf8 = new TextEncoder();
const byteLength = (s: string) => utf8.encode(s).length;

export const Title = z.string().trim().min(1).max(LIMITS.titleMax);
export const Body = z
  .string()
  .refine((s) => byteLength(s) <= LIMITS.bodyMaxBytes, { message: `body exceeds ${LIMITS.bodyMaxBytes} bytes` });
export const Tag = z
  .string()
  .min(1)
  .max(LIMITS.tagMax)
  .regex(/^[a-z0-9-]+$/, 'tags use a-z, 0-9 and -');
export const Tags = z.array(Tag).max(LIMITS.tagsMax);
export const Reason = z.string().trim().min(1).max(LIMITS.reasonMax);
const IsoDate = z.iso.datetime();
const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9_-]{1,64}$`));

export const DecisionId = id('dec');
export const NoteId = id('note');
export const ProjectId = id('prj');

export const Project = z.strictObject({
  id: ProjectId,
  name: z.string().trim().min(1).max(100),
  slug: z.string().regex(/^[a-z0-9-]{1,64}$/),
  description: z.string().max(500).default(''),
  repoPath: z.string().max(500).optional(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type Project = z.infer<typeof Project>;

export const Decision = z.strictObject({
  id: DecisionId,
  projectId: ProjectId,
  title: Title,
  body: Body,
  status: Status,
  tags: Tags,
  source: Actor,
  pinned: z.boolean(),
  flags: z.array(Flag).default([]),
  successorId: DecisionId.nullable().default(null),
  predecessorId: DecisionId.nullable().default(null),
  relatedDecisionIds: z.array(DecisionId).max(20).default([]),
  rejectedReason: Reason.nullable().default(null),
  forgottenAt: IsoDate.nullable().default(null),
  forgottenReason: Reason.nullable().default(null),
  /** Last time recall or search returned it; tracked only while a retention period is set. */
  lastUsedAt: IsoDate.nullable().default(null),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type Decision = z.infer<typeof Decision>;

export const Revision = z.strictObject({
  id: id('rev'),
  decisionId: DecisionId,
  at: IsoDate,
  actor: Actor,
  summary: z.string().max(500),
  previousStatus: Status,
  previousTitle: Title,
  previousBody: Body,
});
export type Revision = z.infer<typeof Revision>;

export const ArchitectureNote = z.strictObject({
  id: NoteId,
  projectId: ProjectId,
  section: Section,
  title: z.string().trim().min(1).max(LIMITS.noteTitleMax),
  body: Body,
  linkedDecisionIds: z.array(DecisionId).max(50).default([]),
  updatedAt: IsoDate,
});
export type ArchitectureNote = z.infer<typeof ArchitectureNote>;

export const MemoryEvent = z.strictObject({
  id: id('evt'),
  projectId: ProjectId,
  type: EventType,
  decisionId: DecisionId.nullable(),
  at: IsoDate,
  actor: Actor,
  detail: z
    .string()
    .max(LIMITS.reasonMax + 100)
    .default(''),
});
export type MemoryEvent = z.infer<typeof MemoryEvent>;

/** One project's whole memory: the JSON file, the export and the IndexedDB record share this shape. */
export const ProjectData = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  project: Project,
  decisions: z.array(Decision).max(LIMITS.decisionsPerProject),
  revisions: z.array(Revision),
  architecture_notes: z.array(ArchitectureNote).max(200),
  events: z.array(MemoryEvent),
});
export type ProjectData = z.infer<typeof ProjectData>;

// ---- Tool inputs (shared by MCP tools, the web UI and tests) ----

export const RememberInput = z.strictObject({
  title: Title,
  body: Body,
  tags: Tags.default([]),
  status: z.enum(['proposed', 'accepted']).optional(),
});
export type RememberInput = z.input<typeof RememberInput>;

export const RecallInput = z.strictObject({
  query: z.string().max(500).default(''),
  tags: Tags.optional(),
  statuses: z.array(Status).max(4).optional(),
  limit: z.number().int().min(1).max(LIMITS.recallMax).default(LIMITS.recallDefault),
});
export type RecallInput = z.input<typeof RecallInput>;

export const ListDecisionsInput = z.strictObject({
  status: Status.optional(),
  tag: Tag.optional(),
  source: Actor.optional(),
  includeForgotten: z.boolean().default(false),
});
export type ListDecisionsInput = z.input<typeof ListDecisionsInput>;

export const SupersedeInput = z.strictObject({
  oldId: DecisionId,
  title: Title,
  body: Body,
  tags: Tags.optional(),
});
export type SupersedeInput = z.input<typeof SupersedeInput>;

export const ForgetInput = z.strictObject({ id: DecisionId, reason: Reason });
export type ForgetInput = z.input<typeof ForgetInput>;

export const RejectInput = z.strictObject({ id: DecisionId, reason: Reason });
export type RejectInput = z.input<typeof RejectInput>;

export const EditInput = z.strictObject({
  id: DecisionId,
  title: Title.optional(),
  body: Body.optional(),
  tags: Tags.optional(),
  relatedDecisionIds: z.array(DecisionId).max(20).optional(),
});
export type EditInput = z.input<typeof EditInput>;

export const NoteInput = z.strictObject({
  id: NoteId.optional(),
  section: Section,
  title: z.string().trim().min(1).max(LIMITS.noteTitleMax),
  body: Body,
  linkedDecisionIds: z.array(DecisionId).max(50).default([]),
});
export type NoteInput = z.input<typeof NoteInput>;
