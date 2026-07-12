// Compact SM-2, tuned for a two-week visit. Mirrors the original client logic,
// now authoritative server-side so a client can't fabricate due dates.
const DAY = 86400000;

export function schedule(card, rating) {
  const now = Date.now();
  let ease = card.ease ?? 2.5;
  let interval = card.interval ?? 0;
  let reps = card.reps ?? 0;
  let lapses = card.lapses ?? 0;

  if (rating === "again") {
    ease = Math.max(1.3, ease - 0.2);
    return { ...card, ease, interval: 0, reps: 0, lapses: lapses + 1, due: now + 5 * 60000 };
  }
  if (rating === "hard") {
    ease = Math.max(1.3, ease - 0.15);
    interval = reps === 0 || interval < 1 ? 0.021 : interval * 1.2;
  } else if (rating === "good") {
    interval = reps === 0 || interval < 1 ? 1 : interval * ease;
  } else if (rating === "easy") {
    ease = ease + 0.1;
    interval = reps === 0 || interval < 1 ? 3 : interval * ease * 1.4;
  } else {
    throw new Error(`invalid rating: ${rating}`);
  }
  interval = Math.round(interval * 100) / 100;
  return { ...card, ease, interval, reps: reps + 1, lapses, due: now + interval * DAY };
}
