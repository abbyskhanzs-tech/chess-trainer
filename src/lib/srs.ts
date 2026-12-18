// Scheduler: FSRS via ts-fsrs. One scheduler for every card type.
import { fsrs, generatorParameters, createEmptyCard, Rating, type Card, type Grade } from 'ts-fsrs';
import { db, type DrillCard } from './db';

const scheduler = fsrs(generatorParameters({ enable_fuzz: true, request_retention: 0.9 }));

export { Rating };

export function newSrs(now = new Date()): Card {
  return createEmptyCard(now);
}

/**
 * Grade from a drill result. Wrong is Again; right but slow or with a hint is Hard;
 * right is Good; right and fast is Easy.
 */
export function gradeFor(correct: boolean, ms: number, hinted = false): Grade {
  if (!correct) return Rating.Again;
  if (hinted || ms > 60_000) return Rating.Hard;
  if (ms < 8_000) return Rating.Easy;
  return Rating.Good;
}

export function schedule(card: Card, grade: Grade, now = new Date()): Card {
  return scheduler.next(card, now, grade).card;
}

export async function review(card: DrillCard, grade: Grade, ms: number): Promise<DrillCard> {
  const updated = { ...card, srs: schedule(card.srs, grade) };
  const d = await db();
  await d.put('cards', updated);
  await d.add('log', { cardId: card.id, at: Date.now(), grade, ms });
  return updated;
}

export async function dueCards(now = new Date(), limit = 200): Promise<DrillCard[]> {
  const d = await db();
  const range = IDBKeyRange.upperBound(now);
  const out: DrillCard[] = [];
  let cursor = await d.transaction('cards').store.index('due').openCursor(range);
  while (cursor && out.length < limit) {
    if (!cursor.value.suspended) out.push(cursor.value);
    cursor = await cursor.continue();
  }
  return out;
}

export async function addCard(card: DrillCard): Promise<boolean> {
  const d = await db();
  if (await d.get('cards', card.id)) return false;
  await d.put('cards', card);
  return true;
}

export function intervalLabel(card: Card, now = new Date()): string {
  const ms = new Date(card.due).getTime() - now.getTime();
  if (ms <= 0) return 'due now';
  const mins = ms / 60000;
  if (mins < 60) return `in ${Math.round(mins)} min`;
  const hours = mins / 60;
  if (hours < 24) return `in ${Math.round(hours)} h`;
  const days = hours / 24;
  if (days < 60) return `in ${Math.round(days)} d`;
  return `in ${Math.round(days / 30)} mo`;
}
