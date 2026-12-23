import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DepartmentConfig, FloorConfig } from '../src/config.ts';
import { parseReviewStatus, readReviews } from '../src/reviews.ts';

const now = new Date(2026, 11, 17, 12, 0, 0).getTime();
const todayStart = new Date(2026, 11, 17).getTime();
const yesterday = new Date(2026, 11, 16, 23, 59, 0).getTime();
const TWO_HOURS = 2 * 60 * 60 * 1000;

const goodReview = { branch: 'feat/review', round: 1, maxRounds: 3, phase: 'reviewing', updatedAt: 500 };

function rawReview(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...goodReview, ...overrides });
}

function review(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...goodReview, updatedAt: now, ...overrides };
}

describe('parseReviewStatus', () => {
  it('parses a review status file', () => {
    expect(parseReviewStatus(rawReview(), 'web')).toEqual({
      id: 'web:feat/review',
      departmentId: 'web',
      branch: 'feat/review',
      round: 1,
      maxRounds: 3,
      phase: 'reviewing',
      updatedAt: 500,
    });
  });

  it('rejects bad JSON', () => {
    expect(parseReviewStatus('{', 'web')).toBeNull();
  });

  it.each([
    ['non-object JSON', '[]'],
    ['null JSON', 'null'],
    ['empty branch', rawReview({ branch: '' })],
    ['non-string branch', rawReview({ branch: 5 })],
    ['round zero', rawReview({ round: 0 })],
    ['fractional round', rawReview({ round: 1.5 })],
    ['non-numeric round', rawReview({ round: '1' })],
    ['maxRounds below round', rawReview({ round: 2, maxRounds: 1 })],
    ['fractional maxRounds', rawReview({ maxRounds: 2.5 })],
    ['non-numeric maxRounds', rawReview({ maxRounds: '3' })],
    ['non-string phase', rawReview({ phase: 1 })],
    ['non-numeric updatedAt', rawReview({ updatedAt: 'today' })],
    ['missing updatedAt', rawReview({ updatedAt: undefined })],
    [
      'infinite updatedAt',
      '{"branch":"feat/review","round":1,"maxRounds":3,"phase":"checks","updatedAt":1e999}',
    ],
  ])('rejects %s', (_label, text) => {
    expect(parseReviewStatus(text, 'web')).toBeNull();
  });

  it('rejects an unknown phase', () => {
    expect(parseReviewStatus(rawReview({ phase: 'done' }), 'web')).toBeNull();
  });
});

describe('readReviews', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'agent-office-reviews-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function webDepartment(worktreesPath = join(root, 'worktrees')): DepartmentConfig {
    return { id: 'web', name: 'Web', isGitRepo: false, path: join(root, 'web'), worktreesPath, worktreeFiles: [] };
  }
  function floorWith(department: DepartmentConfig): FloorConfig[] {
    return [{ id: 'f', name: 'Floor', style: 'office', departments: [department] }];
  }
  async function writeReview(folder: string, status: Record<string, unknown>): Promise<void> {
    const reviewFolder = join(folder, '.opencode', 'review');
    await mkdir(reviewFolder, { recursive: true });
    await writeFile(join(reviewFolder, 'status.json'), JSON.stringify(status));
  }

  it('reads a review in the department path', async () => {
    const department = webDepartment(join(root, 'worktrees'));
    await writeReview(department.path, review());
    expect(await readReviews(floorWith(department), now)).toEqual([
      { id: 'web:feat/review', departmentId: 'web', branch: 'feat/review', ...review() },
    ]);
  });

  it('reads a review in a worktreesPath subfolder', async () => {
    const worktrees = join(root, 'worktrees');
    const department = webDepartment(worktrees);
    await writeReview(join(worktrees, 'task-1'), review({ branch: 'feat/worktree' }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => item.id)).toEqual(['web:feat/worktree']);
  });

  it('skips a missing status file', async () => {
    const department = webDepartment();
    await mkdir(department.path, { recursive: true });
    expect(await readReviews(floorWith(department), now)).toEqual([]);
  });

  it('skips an invalid status file', async () => {
    const department = webDepartment();
    const reviewFolder = join(department.path, '.opencode', 'review');
    await mkdir(reviewFolder, { recursive: true });
    await writeFile(join(reviewFolder, 'status.json'), '{');
    expect(await readReviews(floorWith(department), now)).toEqual([]);
  });

  it('keeps the latest status for a repeated id', async () => {
    const worktrees = join(root, 'worktrees');
    const department = webDepartment(worktrees);
    await writeReview(department.path, review({ phase: 'checks', round: 1, updatedAt: yesterday }));
    await writeReview(join(worktrees, 'task-1'), review({ phase: 'fixing', round: 2, updatedAt: now }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => [item.round, item.phase, item.updatedAt])).toEqual([[2, 'fixing', now]]);
  });

  it('drops an approved review from yesterday', async () => {
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'approved', updatedAt: yesterday }));
    expect(await readReviews(floorWith(department), now)).toEqual([]);
  });

  it('keeps an approved review from today', async () => {
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'approved', updatedAt: todayStart }));
    expect(await readReviews(floorWith(department), now)).toHaveLength(1);
  });

  it('keeps an active review from yesterday', async () => {
    const afterMidnight = new Date(2026, 11, 17, 0, 30, 0).getTime();
    const beforeMidnight = new Date(2026, 11, 16, 23, 59, 0).getTime();
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'fixing', updatedAt: beforeMidnight }));
    expect(await readReviews(floorWith(department), afterMidnight)).toHaveLength(1);
  });

  it('marks a checks review older than two hours as stopped', async () => {
    const updatedAt = now - TWO_HOURS - 60_000;
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'checks', updatedAt }));
    expect(await readReviews(floorWith(department), now)).toEqual([
      { id: 'web:feat/review', departmentId: 'web', ...review({ phase: 'stopped', updatedAt }) },
    ]);
  });

  it('marks a reviewing review older than two hours as stopped', async () => {
    const updatedAt = now - TWO_HOURS - 60_000;
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'reviewing', updatedAt }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => [item.phase, item.updatedAt])).toEqual([['stopped', updatedAt]]);
  });

  it('marks a fixing review older than two hours as stopped', async () => {
    const updatedAt = now - TWO_HOURS - 60_000;
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'fixing', updatedAt }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => [item.phase, item.updatedAt])).toEqual([['stopped', updatedAt]]);
  });

  it('keeps a checks review updated exactly two hours ago', async () => {
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'checks', updatedAt: now - TWO_HOURS }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => item.phase)).toEqual(['checks']);
  });

  it('keeps a reviewing review updated one hour ago', async () => {
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'reviewing', updatedAt: now - 60 * 60 * 1000 }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => item.phase)).toEqual(['reviewing']);
  });

  it('drops a stale active review from yesterday', async () => {
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'checks', updatedAt: yesterday }));
    expect(await readReviews(floorWith(department), now)).toEqual([]);
  });

  it('keeps an approved review from today older than two hours as approved', async () => {
    const department = webDepartment();
    await writeReview(department.path, review({ phase: 'approved', updatedAt: now - 3 * 60 * 60 * 1000 }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => item.phase)).toEqual(['approved']);
  });

  it('reads a review when worktreesPath does not exist', async () => {
    const department = webDepartment(join(root, 'missing-worktrees'));
    await writeReview(department.path, review({ branch: 'feat/no-worktrees' }));
    const result = await readReviews(floorWith(department), now);
    expect(result.map((item) => item.id)).toEqual(['web:feat/no-worktrees']);
  });
});
