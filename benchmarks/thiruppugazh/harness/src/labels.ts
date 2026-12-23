/**
 * Benchmark labels (contracts.md C17) and the held-out guard (phases.md T0.4).
 *
 * Every CLI that reads labels must go through `loadLabels`, so the held-out
 * test split can only be read once a final run has been authorized in
 * `specs/changes.md`.
 */
import { createHash } from 'node:crypto';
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

/** C17 / CR-10: review states and vote verdicts. */
export const REVIEW_STATES = ['proposed', 'approved', 'disputed', 'rejected'] as const;
export const VERDICTS = ['accept', 'reject'] as const;

const ReviewSchema = z.object({
  state: z.enum(REVIEW_STATES),
  votes: z.array(z.object({ reviewer: nonEmpty, verdict: z.enum(VERDICTS) })).max(2),
});

const LineKeySchema = z.object({ song_number: nonEmpty, line_no: lineNo });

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
    // C17 / CR-10: lines judged plausible but wrong.
    confusable: z.array(LineKeySchema),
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
    const reviewers = l.review.votes.map((v) => v.reviewer);
    if (new Set(reviewers).size !== reviewers.length) {
      ctx.addIssue({ code: 'custom', path: ['review', 'votes'], message: 'a reviewer votes at most once' });
    }
    if (reviewers.includes(l.annotator)) {
      ctx.addIssue({ code: 'custom', path: ['review', 'votes'], message: 'the annotator cannot review their own label' });
    }
    const key = (k: { song_number: string; line_no: number }) => `${k.song_number}\u0000${k.line_no}`;
    const accepted = new Set(l.accept.map(key));
    if (accepted.size !== l.accept.length) {
      ctx.addIssue({ code: 'custom', path: ['accept'], message: 'accept has duplicate lines' });
    }
    const confusable = l.confusable.map(key);
    if (new Set(confusable).size !== confusable.length) {
      ctx.addIssue({ code: 'custom', path: ['confusable'], message: 'confusable has duplicates' });
    }
    if (confusable.some((k) => accepted.has(k))) {
      ctx.addIssue({ code: 'custom', path: ['confusable'], message: 'confusable lists an accepted line' });
    }
    if (l.category === 'cross_line' && l.accept_song === null) {
      ctx.addIssue({ code: 'custom', path: ['accept_song'], message: 'a cross_line label sets accept_song' });
    }
  });

export type Label = z.infer<typeof LabelSchema>;

/**
 * C17 evaluation eligibility (CR-10): only approved labels with a completed
 * double review may be scored. `loadLabels` reads evaluation splits, so it
 * enforces this; working files are validated by the label tools instead.
 */
export function isEvaluationEligible(l: Label): boolean {
  return l.review.state === 'approved' && l.review.votes.length === 2;
}

export type LoadLabelsOptions = {
  /** Environment to read `PG_TAMIL_FINAL_AUTH` from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** Where final-run authorizations are recorded. Defaults to `specs/changes.md`. */
  changesPath?: string;
  /**
   * Refuse labels that are not evaluation-eligible (C17, CR-10). Defaults to
   * `true`, since the harness scores evaluation splits. Label tools pass `false`
   * to validate working files, which may hold any review state.
   */
  requireEligible?: boolean;
  /** The SHA-256 the file must have. Checked on the bytes that are then parsed. */
  sha256?: string;
};

/** Song families stay in one split, so they tell which split a label belongs to. */
export const songFamilies = (labels: readonly Label[]) => new Set(labels.map((l) => l.song_family));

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

  const bytes = await readFile(path);
  if (opts.sha256 !== undefined && createHash('sha256').update(bytes).digest('hex') !== opts.sha256) {
    throw new Error(`${path} differs from the frozen hash ${opts.sha256}`);
  }
  const text = bytes.toString('utf8');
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
    } catch {
      // The parser's message quotes the text, which may be held out.
      throw new Error(`${where}: invalid JSON`);
    }
    const parsed = LabelSchema.safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((iss) => `${iss.path.join('.') || '(label)'}: ${iss.message}`).join('; ');
      throw new Error(`${where}: invalid label: ${issues}`);
    }
    if (seen.has(parsed.data.id)) throw new Error(`${where}: duplicate label id ${parsed.data.id}`);
    if (opts.requireEligible !== false && !isEvaluationEligible(parsed.data)) {
      throw new Error(`${where}: label ${parsed.data.id} is not evaluation-eligible (needs state approved and two votes)`);
    }
    seen.add(parsed.data.id);
    labels.push(parsed.data);
  }

  if (!heldOutName && labels.some((l) => l.split === 'test')) {
    await assertFinalRunAuthorized(path, env, changesPath);
  }
  return labels;
}

/**
 * Loads a whole evaluation split for a report CLI. The held-out split also needs
 * the explicit `--final` flag, on top of the authorization `loadLabels` checks.
 */
export async function loadSplit(
  split: Split,
  { dir, final = false, ...opts }: Pick<LoadLabelsOptions, 'env' | 'changesPath' | 'sha256'> & { dir?: string; final?: boolean } = {},
): Promise<Label[]> {
  if (split === 'test' && !final) throw new Error('refusing the held-out split without --final');
  if (split !== 'test' && final) throw new Error('--final applies only to the held-out split');
  const path = labelsPath(split, dir);
  // Without --final no recorded authorization applies, so a dev file that links to
  // held-out data is refused before it is read.
  const labels = await loadLabels(path, final ? opts : { ...opts, env: {} });
  if (labels.length === 0) throw new Error(`${path}: no labels`);
  const stray = labels.find((l) => l.split !== split);
  if (stray) throw new Error(`${path}: label ${stray.id} belongs to split ${stray.split}`);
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
  const id = finalAuthorization(env);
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

/** The authorization id that a final run is started with. */
export const finalAuthorization = (env: Record<string, string | undefined> = process.env): string | undefined =>
  env.PG_TAMIL_FINAL_AUTH?.trim() || undefined;

/** Ids of every `final-run authorization: <id>` line (list markers allowed). */
export function recordedAuthorizations(changes: string): Set<string> {
  const ids = new Set<string>();
  for (const line of changes.split('\n')) {
    const m = /^\s*(?:[-*+]\s+)?final-run authorization:\s*(\S+)\s*$/.exec(line);
    if (m) ids.add(m[1]!);
  }
  return ids;
}
