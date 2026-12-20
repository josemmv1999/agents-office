import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REVIEW_PHASES, type Review, type ReviewPhase } from '@agent-office/shared';
import type { DepartmentConfig, FloorConfig } from './config.ts';
import { isRecord } from './guards.ts';
import { startOfLocalDay } from './time.ts';

const ACTIVE_PHASES: readonly ReviewPhase[] = ['checks', 'reviewing', 'fixing'];
const STALE_REVIEW_MS = 2 * 60 * 60 * 1000;

interface ReviewFile {
  departmentId: string;
  file: string;
}

function isReviewPhase(value: unknown): value is ReviewPhase {
  return typeof value === 'string' && REVIEW_PHASES.includes(value);
}
function isInteger(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}
export function parseReviewStatus(raw: string, departmentId: string): Review | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { branch, round, maxRounds, phase, updatedAt } = parsed;
  if (typeof branch !== 'string' || branch.length === 0) return null;
  if (!isInteger(round, 1)) return null;
  if (!isInteger(maxRounds, round)) return null;
  if (!isReviewPhase(phase)) return null;
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return null;
  return { id: `${departmentId}:${branch}`, departmentId, branch, round, maxRounds, phase, updatedAt };
}
function statusFile(folder: string): string {
  return join(folder, '.opencode', 'review', 'status.json');
}
async function readDirectory(path: string): Promise<Dirent[]> {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch {
    return [];
  }
}
async function departmentReviewFiles(department: DepartmentConfig): Promise<ReviewFile[]> {
  const own = { departmentId: department.id, file: statusFile(department.path) };
  const worktreesPath = department.worktreesPath;
  if (worktreesPath === undefined) return [own];
  const entries = await readDirectory(worktreesPath);
  const worktrees = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ departmentId: department.id, file: statusFile(join(worktreesPath, entry.name)) }));
  return [own, ...worktrees];
}
async function readReviewFile({ departmentId, file }: ReviewFile): Promise<Review | null> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch {
    return null;
  }
  return parseReviewStatus(raw, departmentId);
}
function isShown(review: Review, today: number): boolean {
  return ACTIVE_PHASES.includes(review.phase) || review.updatedAt >= today;
}
function keepLatest(reviews: readonly Review[]): Review[] {
  const latest = reviews.reduce<Map<string, Review>>((byId, review) => {
    const current = byId.get(review.id);
    if (current === undefined || review.updatedAt > current.updatedAt) byId.set(review.id, review);
    return byId;
  }, new Map());
  return [...latest.values()];
}
function staleReview(review: Review, now: number): Review {
  const isActive = ACTIVE_PHASES.includes(review.phase);
  if (!isActive || now - review.updatedAt <= STALE_REVIEW_MS) return review;
  return { ...review, phase: 'stopped' };
}
export async function readReviews(floors: readonly FloorConfig[], now: number): Promise<Review[]> {
  const today = startOfLocalDay(now);
  const departments = floors.flatMap((floor) => floor.departments);
  const files = (await Promise.all(departments.map(departmentReviewFiles))).flat();
  const reviews = await Promise.all(files.map(readReviewFile));
  const parsed = reviews.filter((review): review is Review => review !== null);
  return keepLatest(parsed)
    .map((review) => staleReview(review, now))
    .filter((review) => isShown(review, today));
}
