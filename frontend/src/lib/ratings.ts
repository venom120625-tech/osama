// Interview ratings: an editable list of criteria scored 1-5 stars. The three original criteria keep fixed ids
// so the PER report and CSV export (which read `candidate.rating`) stay in step.
import type { Candidate, RatingRow } from './types';

const BASE: { id: 'technical' | 'communication' | 'culture'; label: string }[] = [
  { id: 'technical', label: 'Technical' },
  { id: 'communication', label: 'Communication' },
  { id: 'culture', label: 'Culture / Attitude' },
];

export const RATING_SUGGESTIONS = ['Problem solving', 'Domain knowledge', 'Leadership', 'Teamwork', 'Presentation', 'Attitude & motivation'];
export const MAX_RATING_ROWS = 12;

export function getRatings(c: Pick<Candidate, 'rating' | 'ratings'>): RatingRow[] {
  return c.ratings?.length ? c.ratings : BASE.map((b) => ({ id: b.id, label: b.label, score: c.rating[b.id] || 0 }));
}

/** Patch for updateCandidate: the full list plus the legacy three-field rating. */
export function ratingsPatch(rows: RatingRow[]): Pick<Candidate, 'ratings' | 'rating'> {
  const score = (id: string) => rows.find((r) => r.id === id)?.score || 0;
  return { ratings: rows, rating: { technical: score('technical'), communication: score('communication'), culture: score('culture') } };
}

/** Average of the rated criteria (0 when nothing is rated yet). */
export function ratingAverage(c: Pick<Candidate, 'rating' | 'ratings'>): number {
  const rated = getRatings(c).map((r) => r.score).filter(Boolean);
  return rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : 0;
}

export const newRatingRow = (label = ''): RatingRow => ({ id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, label, score: 0 });
