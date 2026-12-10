// The day's program of a class, worked out without the database: which activities fit a slot, and the
// choice of one per activity slot (age of the class, length of the slot, what it asks for, a varied day,
// nothing done in the last days). A bit of chance, so "generate again" gives something else.

export type SlotKind = 'routine' | 'activity';
export type SlotNeed = 'any' | 'calm' | 'active' | 'outdoor';
export type Category = 'motor' | 'language' | 'art' | 'music' | 'sensory' | 'autonomy' | 'discovery' | 'free_play';
export type Place = 'indoor' | 'outdoor' | 'any';
export type Pace = 'calm' | 'active';

export interface Slot {
  position: number;
  /** "HH:mm" */
  start: string;
  durationMin: number;
  kind: SlotKind;
  routine?: string | null;
  labelFr?: string | null;
  labelAr?: string | null;
  need: SlotNeed;
}

export interface Candidate {
  id: string;
  category: Category;
  ageMinMonths: number;
  ageMaxMonths: number;
  durationMin: number;
  place: Place;
  pace: Pace;
}

/** The ages of the class's children, in months (null: no child, every age goes). */
export interface AgeRange {
  min: number;
  max: number;
  median: number;
}

export interface PlannedSlot extends Slot {
  activityId: string | null;
}

export type Rng = () => number;

/** A repeatable random generator (tests, or a seed). */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whole months between a birth date and a day. */
export function ageInMonths(birth: Date, on: Date): number {
  let months = (on.getUTCFullYear() - birth.getUTCFullYear()) * 12 + (on.getUTCMonth() - birth.getUTCMonth());
  if (on.getUTCDate() < birth.getUTCDate()) months -= 1;
  return Math.max(0, months);
}

export function ageRangeOf(ages: number[]): AgeRange | null {
  if (!ages.length) return null;
  const sorted = [...ages].sort((a, b) => a - b);
  return { min: sorted[0], max: sorted[sorted.length - 1], median: sorted[Math.floor(sorted.length / 2)] };
}

/** "HH:mm" + minutes → "HH:mm" */
export function addMinutes(start: string, minutes: number): string {
  const [h, m] = start.split(':').map(Number);
  const total = (h * 60 + m + minutes + 24 * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Room left over: an activity may run a little longer than its slot. */
const OVERRUN_MIN = 5;

/** Whether an activity can fill a slot: the age of the class, the length, what the slot asks for. */
export function fits(activity: Candidate, slot: Slot, ages: AgeRange | null): boolean {
  if (slot.kind !== 'activity') return false;
  if (ages && (activity.ageMinMonths > ages.max || activity.ageMaxMonths < ages.min)) return false;
  if (activity.durationMin > slot.durationMin + OVERRUN_MIN) return false;
  switch (slot.need) {
    case 'outdoor':
      return activity.place !== 'indoor';
    case 'calm':
      return activity.pace === 'calm' && activity.place !== 'outdoor';
    case 'active':
      return activity.pace === 'active' && activity.place !== 'outdoor';
    default:
      // An ordinary slot is spent inside: the outdoor-only activities wait for an outdoor slot.
      return activity.place !== 'outdoor';
  }
}

interface Context {
  ages: AgeRange | null;
  /** Activity id → how many class days ago it was done (1: the day before). */
  recent: Map<string, number>;
  /** Categories already in the day (other slots). */
  usedCategories: Category[];
  /** Activities already in the day (other slots). */
  usedIds: Set<string>;
  rng: Rng;
}

/** How good an activity is for a slot (higher is better); null when it does not fit. */
export function score(activity: Candidate, slot: Slot, ctx: Context): number | null {
  if (!fits(activity, slot, ctx.ages) || ctx.usedIds.has(activity.id)) return null;
  let s = 0;
  // A varied day: each time the category is already there, a little less.
  s -= 3 * ctx.usedCategories.filter((c) => c === activity.category).length;
  // Not what was done these last days, the day before least of all.
  const daysAgo = ctx.recent.get(activity.id);
  if (daysAgo !== undefined) s -= 6 / daysAgo + 1;
  // Made for the middle of the class rather than its edges.
  if (ctx.ages && (ctx.ages.median < activity.ageMinMonths || ctx.ages.median > activity.ageMaxMonths)) s -= 2;
  // Fills its slot rather than leaving half of it empty.
  s -= Math.abs(slot.durationMin - activity.durationMin) / Math.max(slot.durationMin, 1);
  // A little chance, so that two days (or "generate again") differ.
  s += ctx.rng() * 2;
  return s;
}

/** The best activity for a slot, or null if none fits. */
export function pick(candidates: Candidate[], slot: Slot, ctx: Context): Candidate | null {
  let best: Candidate | null = null;
  let bestScore = -Infinity;
  for (const a of candidates) {
    const s = score(a, slot, ctx);
    if (s !== null && s > bestScore) {
      best = a;
      bestScore = s;
    }
  }
  return best;
}

export interface GenerateInput {
  slots: Slot[];
  candidates: Candidate[];
  ages: AgeRange | null;
  /** Activity id → class days ago (1: the day before). */
  recent?: Map<string, number>;
  /** Slots to leave as they are (position → activity id), e.g. when only one slot is generated again. */
  keep?: Map<number, string | null>;
  rng?: Rng;
}

/** The program of a day: every slot of the template, an activity chosen for each activity slot. */
export function generateDay(input: GenerateInput): PlannedSlot[] {
  const rng = input.rng ?? Math.random;
  const recent = input.recent ?? new Map<string, number>();
  const byId = new Map(input.candidates.map((c) => [c.id, c]));
  const slots = [...input.slots].sort((a, b) => a.position - b.position);
  const chosen = new Map<number, string | null>();
  const usedCategories: Category[] = [];
  const usedIds = new Set<string>();
  const use = (id: string | null) => {
    if (!id) return;
    usedIds.add(id);
    const c = byId.get(id);
    if (c) usedCategories.push(c.category);
  };
  // What is kept counts first, so that the new choices go well with it.
  for (const [position, id] of input.keep ?? []) {
    chosen.set(position, id);
    use(id);
  }
  // The most demanding slots first (outdoor, calm, active), then the shortest: they have the fewest options.
  const order = slots
    .filter((s) => s.kind === 'activity' && !chosen.has(s.position))
    .sort((a, b) => Number(a.need === 'any') - Number(b.need === 'any') || a.durationMin - b.durationMin);
  for (const slot of order) {
    const c = pick(input.candidates, slot, { ages: input.ages, recent, usedCategories, usedIds, rng });
    chosen.set(slot.position, c?.id ?? null);
    use(c?.id ?? null);
  }
  return slots.map((s) => ({ ...s, activityId: s.kind === 'activity' ? (chosen.get(s.position) ?? null) : null }));
}

/** What a template must look like: times in order, no overlap, at least one slot. */
export function templateProblem(slots: Pick<Slot, 'start' | 'durationMin'>[]): string | null {
  if (!slots.length) return 'A day needs at least one slot';
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  for (let i = 1; i < slots.length; i++) {
    if (toMin(slots[i].start) < toMin(slots[i - 1].start) + slots[i - 1].durationMin) return 'The slots overlap or are not in order';
  }
  return null;
}

/** The day a new school starts from: a nursery's usual day. */
export const DEFAULT_TEMPLATE: Omit<Slot, 'position'>[] = [
  { start: '08:00', durationMin: 60, kind: 'routine', routine: 'arrival', need: 'any' },
  { start: '09:00', durationMin: 45, kind: 'activity', need: 'any' },
  { start: '09:45', durationMin: 15, kind: 'routine', routine: 'snack', need: 'any' },
  { start: '10:00', durationMin: 60, kind: 'activity', need: 'outdoor' },
  { start: '11:00', durationMin: 15, kind: 'routine', routine: 'hygiene', need: 'any' },
  { start: '11:15', durationMin: 30, kind: 'activity', need: 'calm' },
  { start: '11:45', durationMin: 45, kind: 'routine', routine: 'meal', need: 'any' },
  { start: '12:30', durationMin: 120, kind: 'routine', routine: 'nap', need: 'any' },
  { start: '14:30', durationMin: 45, kind: 'activity', need: 'any' },
  { start: '15:15', durationMin: 30, kind: 'routine', routine: 'afternoon_snack', need: 'any' },
  { start: '15:45', durationMin: 30, kind: 'activity', need: 'active' },
  { start: '16:15', durationMin: 45, kind: 'routine', routine: 'departure', need: 'any' },
];

export const ROUTINES = ['arrival', 'snack', 'meal', 'nap', 'hygiene', 'afternoon_snack', 'departure', 'custom'] as const;
