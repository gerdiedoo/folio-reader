import type { LexiconEntry } from '../types';
export function isReviewDue(card: LexiconEntry, now = Date.now()): boolean {
  const due = card.nextReviewAt ? Date.parse(card.nextReviewAt) : NaN;
  return !Number.isFinite(due) || due <= now;
}
export function reviewCard(card: LexiconEntry, level: number, now = Date.now()): LexiconEntry {
  if (!Number.isInteger(level) || level < 1 || level > 5 || !Number.isFinite(now)) throw Error('Invalid vocabulary review.');
  const previous = card.reviewIntervalDays ?? 0;
  const days = level <= 2 ? 10 / 1440 : level <= 4 ? Math.min(30, Math.max(1, previous * 2)) : Math.min(180, Math.max(4, previous * 2.5));
  return { ...card, masteryLevel: level, reviewedAt: new Date(now).toISOString(), nextReviewAt: new Date(now + days * 86400000).toISOString(), reviewIntervalDays: days, reviewCount: Math.min(Number.MAX_SAFE_INTEGER, (card.reviewCount ?? 0) + 1) };
}
