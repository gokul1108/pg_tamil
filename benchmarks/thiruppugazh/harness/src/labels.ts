/**
 * Benchmark labels (contracts.md C17) and the held-out guard (phases.md T0.4).
 *
 * Every CLI that reads labels must go through `loadLabels`, so the held-out
 * test split can only be read once a final run has been authorized in
 * `specs/changes.md`.
 */
import { readFile, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Repository root, resolved from this file rather than the process cwd. */
const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

export const DEFAULT_CHANGES_PATH = join(REPO_ROOT, 'specs', 'changes.md');
export const DEFAULT_LABELS_DIR = join(REPO_ROOT, 'benchmarks', 'thiruppugazh', 'labels');

export const CATEGORIES = [
  'exact',
  'partial',
  'spacing',
  'tanglish',
  'typo',
  'literary',
  'cross_line',
  'negative',
  'ambiguous',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const SPLITS = ['dev', 'test'] as const;
export type Split = (typeof SPLITS)[number];

const nonEmpty = z.string().min(1);
const lineNo = z.number().int().positive();

/** Labels carry boundary JSON spans, so the unit is always `utf16` (C4, C17). */
const SpanSchema = z
  .object({
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative(),
    unit: z.literal('utf16'),
  })
  .refine((s) => s.end >= s.start, { message: 'span end must not precede start' });

const AcceptSchema = z.object({
  song_number: nonEmpty,
  line_no: lineNo,
  spans: z.array(SpanSchema),
});

const AcceptSongSchema = z.object({
  song_number: nonEmpty,
  supporting_lines: z.array(lineNo),
});

const ReviewSchema = z.object({
  state: nonEmpty,
  votes: z.array(z.object({ reviewer: nonEmpty, verdict: nonEmpty })),
});

export const LabelSchema = z
  .object({
    id: nonEmpty,
    query: z.string(),
    category: z.enum(CATEGORIES),
    split: z.enum(SPLITS),
    song_family: nonEmpty,
    edition_code: nonEmpty,
    edition_revision: nonEmpty,
    accept: z.array(AcceptSchema),
    accept_song: AcceptSongSchema.nullable(),
    // C17 fixes no element shape for `confusable` (its example is `[]`).
    confusable: z.array(z.unknown()),
    annotator: nonEmpty,
    review: ReviewSchema,
    alias_served: z.boolean(),
  })
  .superRefine((l, ctx) => {
    if (l.category === 'negative') {
      if (l.accept.length > 0) {
        ctx.addIssue({ code: 'custom', path: ['accept'], message: 'a negative label has accept: []' });
      }
      if (l.song_family !== `neg-${l.id}`) {
        ctx.addIssue({ code: 'custom', path: ['song_family'], message: `a negative label's song_family is neg-${l.id}` });
      }
    }
    if (l.category === 'cross_line' && l.accept_song === null) {
      ctx.addIssue({ code: 'custom', path: ['accept_song'], message: 'a cross_line label sets accept_song' });
    }
  });

export type Label = z.infer<typeof LabelSchema>;

export type LoadLabelsOptions = {
  /** Environment to read `PG_TAMIL_FINAL_AUTH` from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Where final-run authorizations are recorded. Defaults to `specs/changes.md`. */
  changesPath?: string;
};

/** The path of a split's label file. CLIs build label paths only through this. */
export function labelsPath(split: Split, dir: string = DEFAULT_LABELS_DIR): string {
  return join(dir, `${split}.jsonl`);
}

/**
 * Reads and validates a JSONL label file.
 *
 * Refuses held-out data (a file named like `labelsPath('test')`, or any label with
 * `split: "test"`) unless `PG_TAMIL_FINAL_AUTH` is set and equals the id of a
 * `final-run authorization: <id>` line in `specs/changes.md`.
 */
export async function loadLabels(path: string, opts: LoadLabelsOptions = {}): Promise<Label[]> {
  const env = opts.env ?? process.env;
  const changesPath = opts.changesPath ?? DEFAULT_CHANGES_PATH;

  // Check the name before reading, so unauthorized runs never read held-out text.
  // Compare case-insensitively and through symlinks, so `TEST.jsonl` or a link to
  // `test.jsonl` cannot bypass the guard. A missing file falls through to readFile.
  const heldOut = basename(labelsPath('test')).toLowerCase();
  const isHeldOut = (p: string) => basename(p).toLowerCase() === heldOut;
  const resolved = await realpath(path).catch(() => path);
  const heldOutName = isHeldOut(path) || isHeldOut(resolved);
  if (heldOutName) await assertFinalRunAuthorized(path, env, changesPath);

  const text = await readFile(path, 'utf8');
  const labels: Label[] = [];
  const seen = new Set<string>();
  const rows = text.split('\n');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!.trim();
    if (row === '') continue;
    const where = `${path}: line ${i + 1}`;
    let json: unknown;
    try {
      json = JSON.parse(row);
    } catch (e) {
      throw new Error(`${where}: invalid JSON (${(e as Error).message})`);
    }
    const parsed = LabelSchema.safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((iss) => `${iss.path.join('.') || '(label)'}: ${iss.message}`).join('; ');
      throw new Error(`${where}: invalid label: ${issues}`);
    }
    if (seen.has(parsed.data.id)) throw new Error(`${where}: duplicate label id ${parsed.data.id}`);
    seen.add(parsed.data.id);
    labels.push(parsed.data);
  }

  if (!heldOutName && labels.some((l) => l.split === 'test')) {
    await assertFinalRunAuthorized(path, env, changesPath);
  }
  return labels;
}

async function assertFinalRunAuthorized(
  path: string,
  env: Record<string, string | undefined>,
  changesPath: string,
): Promise<void> {
  const refuse = (why: string): never => {
    throw new Error(`refusing to read held-out labels in ${path}: ${why}`);
  };
  const id = env.PG_TAMIL_FINAL_AUTH?.trim();
  if (!id) refuse('PG_TAMIL_FINAL_AUTH is not set');

  let changes: string;
  try {
    changes = await readFile(changesPath, 'utf8');
  } catch {
    return refuse(`cannot read ${changesPath} to check the final-run authorization`);
  }
  if (!recordedAuthorizations(changes).has(id!)) {
    refuse(`no "final-run authorization: ${id}" line in ${changesPath}`);
  }
}

/** Ids of every `final-run authorization: <id>` line (list markers allowed). */
export function recordedAuthorizations(changes: string): Set<string> {
  const ids = new Set<string>();
  for (const line of changes.split('\n')) {
    const m = /^\s*(?:[-*+]\s+)?final-run authorization:\s*(\S+)\s*$/.exec(line);
    if (m) ids.add(m[1]!);
  }
  return ids;
}
