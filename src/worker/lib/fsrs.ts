import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from "ts-fsrs";
import type { FsrsCard, FsrsIntervalPreview } from "../../shared/types";

const params = generatorParameters({
  request_retention: 0.9,
  enable_fuzz: true,
});

const scheduler = fsrs(params);

export const RATING_LABELS_UK: Record<1 | 2 | 3 | 4, string> = {
  1: "Знову",
  2: "Важко",
  3: "Добре",
  4: "Легко",
};

function toGrade(rating: 1 | 2 | 3 | 4): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

export function cardRowToFsrs(row: FsrsCard): Card {
  const empty = createEmptyCard(new Date(row.due));
  return {
    ...empty,
    due: new Date(row.due),
    stability: row.stability,
    difficulty: row.difficulty,
    scheduled_days: row.scheduled_days,
    learning_steps: row.learning_steps,
    reps: row.reps,
    lapses: row.lapses,
    state: row.state as State,
    last_review: row.last_review ? new Date(row.last_review) : undefined,
  };
}

export function formatIntervalUk(from: Date, to: Date): string {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return "<1 хв";
  if (diffMin < 60) return `${diffMin} хв`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} год`;
  const diffDays = Math.round(diffMs / 86400000);
  if (diffDays === 1) return "1 дн";
  if (diffDays < 30) return `${diffDays} дн`;
  const diffMonths = Math.round(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths} міс`;
  const diffYears = (diffDays / 365).toFixed(1);
  return `${diffYears} р`;
}

export function getIntervalPreviews(
  row: FsrsCard,
  now: Date = new Date()
): FsrsIntervalPreview[] {
  const card = cardRowToFsrs(row);
  const record = scheduler.repeat(card, now);
  return ([1, 2, 3, 4] as const).map((rating) => {
    const nextCard = record[toGrade(rating)].card;
    return {
      rating,
      label: RATING_LABELS_UK[rating],
      due: nextCard.due.toISOString(),
      intervalText: formatIntervalUk(now, nextCard.due),
    };
  });
}

export interface ScheduledUpdate {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: string;
}

export function scheduleReview(
  row: FsrsCard,
  rating: 1 | 2 | 3 | 4,
  now: Date = new Date()
): { update: ScheduledUpdate; nextIntervalText: string } {
  const card = cardRowToFsrs(row);
  const result = scheduler.next(card, now, toGrade(rating));
  const next = result.card;

  const prevLastReview = row.last_review ? new Date(row.last_review) : null;
  const elapsedDays = prevLastReview
    ? Math.max(0, Math.floor((now.getTime() - prevLastReview.getTime()) / 86400000))
    : 0;

  return {
    update: {
      due: next.due.toISOString(),
      stability: next.stability,
      difficulty: next.difficulty,
      elapsed_days: elapsedDays,
      scheduled_days: next.scheduled_days,
      learning_steps: next.learning_steps,
      reps: next.reps,
      lapses: next.lapses,
      state: next.state as number,
      last_review: (next.last_review ?? now).toISOString(),
    },
    nextIntervalText: formatIntervalUk(now, next.due),
  };
}
