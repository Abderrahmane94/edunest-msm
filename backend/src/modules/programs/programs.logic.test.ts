import { describe, it, expect } from 'vitest';
import {
  addMinutes,
  ageInMonths,
  ageRangeOf,
  DEFAULT_TEMPLATE,
  fits,
  generateDay,
  seeded,
  templateProblem,
  type Candidate,
  type Slot,
} from './programs.logic';

const act = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id,
  category: 'art',
  ageMinMonths: 12,
  ageMaxMonths: 72,
  durationMin: 30,
  place: 'indoor',
  pace: 'calm',
  ...over,
});
const slot = (position: number, over: Partial<Slot> = {}): Slot => ({ position, start: '09:00', durationMin: 45, kind: 'activity', need: 'any', ...over });
const template: Slot[] = DEFAULT_TEMPLATE.map((s, position) => ({ ...s, position }));

describe('the activities that fit a slot', () => {
  const ages = ageRangeOf([30, 36, 40])!;

  it('takes the age of the class into account', () => {
    expect(fits(act('a', { ageMinMonths: 48, ageMaxMonths: 72 }), slot(0), ages)).toBe(false);
    expect(fits(act('a', { ageMinMonths: 6, ageMaxMonths: 24 }), slot(0), ages)).toBe(false);
    expect(fits(act('a', { ageMinMonths: 36, ageMaxMonths: 72 }), slot(0), ages)).toBe(true);
    expect(fits(act('a', { ageMinMonths: 48, ageMaxMonths: 72 }), slot(0), null)).toBe(true);
  });

  it('must hold in the slot, a few minutes over at most', () => {
    expect(fits(act('a', { durationMin: 50 }), slot(0, { durationMin: 45 }), ages)).toBe(true);
    expect(fits(act('a', { durationMin: 60 }), slot(0, { durationMin: 45 }), ages)).toBe(false);
  });

  it('follows what the slot asks for', () => {
    const outside = act('o', { place: 'outdoor', pace: 'active' });
    const either = act('e', { place: 'any', pace: 'active' });
    const calm = act('c');
    expect(fits(outside, slot(0, { need: 'outdoor' }), ages)).toBe(true);
    expect(fits(either, slot(0, { need: 'outdoor' }), ages)).toBe(true);
    expect(fits(calm, slot(0, { need: 'outdoor' }), ages)).toBe(false);
    expect(fits(calm, slot(0, { need: 'calm' }), ages)).toBe(true);
    expect(fits(either, slot(0, { need: 'calm' }), ages)).toBe(false);
    expect(fits(either, slot(0, { need: 'active' }), ages)).toBe(true);
    // An ordinary slot is inside.
    expect(fits(outside, slot(0), ages)).toBe(false);
    expect(fits(either, slot(0), ages)).toBe(true);
  });

  it('never fills a routine moment', () => {
    expect(fits(act('a'), slot(0, { kind: 'routine', routine: 'meal' }), ages)).toBe(false);
  });
});

describe('the program of a day', () => {
  const library: Candidate[] = [
    act('paint', { category: 'art' }),
    act('collage', { category: 'art' }),
    act('story', { category: 'language' }),
    act('songs', { category: 'music' }),
    act('sand', { category: 'sensory' }),
    act('garden', { category: 'discovery', place: 'outdoor', pace: 'active', durationMin: 45 }),
    act('ball', { category: 'motor', place: 'any', pace: 'active' }),
    act('dance', { category: 'music', pace: 'active' }),
    act('puzzle', { category: 'free_play' }),
  ];

  it('keeps every slot of the template and fills only the activity slots', () => {
    const day = generateDay({ slots: template, candidates: library, ages: ageRangeOf([30, 36]), rng: seeded(1) });
    expect(day).toHaveLength(template.length);
    for (const s of day) {
      if (s.kind === 'routine') expect(s.activityId).toBeNull();
      else expect(s.activityId).not.toBeNull();
    }
  });

  it('puts an outdoor activity in the outdoor slot, never twice the same activity', () => {
    for (let seed = 1; seed < 30; seed++) {
      const day = generateDay({ slots: template, candidates: library, ages: null, rng: seeded(seed) });
      const outdoor = day.find((s) => s.need === 'outdoor')!;
      expect(['garden', 'ball']).toContain(outdoor.activityId);
      const ids = day.map((s) => s.activityId).filter(Boolean);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('varies the categories of the day', () => {
    const slots = [slot(0), slot(1), slot(2)];
    const lib = [act('p1', { category: 'art' }), act('p2', { category: 'art' }), act('p3', { category: 'art' }), act('s', { category: 'language' }), act('m', { category: 'music' })];
    for (let seed = 1; seed < 30; seed++) {
      const day = generateDay({ slots, candidates: lib, ages: null, rng: seeded(seed) });
      const cats = day.map((s) => lib.find((a) => a.id === s.activityId)!.category);
      expect(new Set(cats).size).toBe(3);
    }
  });

  it('avoids what was done the day before', () => {
    const lib = [act('yesterday'), act('other', { category: 'music' })];
    for (let seed = 1; seed < 30; seed++) {
      const day = generateDay({ slots: [slot(0)], candidates: lib, ages: null, recent: new Map([['yesterday', 1]]), rng: seeded(seed) });
      expect(day[0].activityId).toBe('other');
    }
  });

  it('leaves a slot empty when nothing fits, rather than failing', () => {
    const day = generateDay({ slots: [slot(0, { need: 'outdoor' })], candidates: [act('inside')], ages: null, rng: seeded(3) });
    expect(day[0].activityId).toBeNull();
  });

  it('keeps the slots it is told to keep, and chooses around them', () => {
    const lib = [act('a1', { category: 'art' }), act('a2', { category: 'art' }), act('l', { category: 'language' })];
    for (let seed = 1; seed < 20; seed++) {
      const day = generateDay({ slots: [slot(0), slot(1)], candidates: lib, ages: null, keep: new Map([[0, 'a1']]), rng: seeded(seed) });
      expect(day[0].activityId).toBe('a1');
      expect(day[1].activityId).toBe('l');
    }
  });

  it('is the same with the same seed, and changes with another', () => {
    const a = generateDay({ slots: template, candidates: library, ages: null, rng: seeded(7) });
    const b = generateDay({ slots: template, candidates: library, ages: null, rng: seeded(7) });
    expect(a).toEqual(b);
    const others = [8, 9, 10, 11].map((s) => generateDay({ slots: template, candidates: library, ages: null, rng: seeded(s) }));
    expect(others.some((o) => JSON.stringify(o) !== JSON.stringify(a))).toBe(true);
  });
});

describe('helpers', () => {
  it('counts whole months of age', () => {
    expect(ageInMonths(new Date('2024-03-15'), new Date('2026-03-14'))).toBe(23);
    expect(ageInMonths(new Date('2024-03-15'), new Date('2026-03-15'))).toBe(24);
  });

  it('adds minutes to a time', () => {
    expect(addMinutes('08:45', 30)).toBe('09:15');
    expect(addMinutes('23:50', 20)).toBe('00:10');
  });

  it('checks that a template is in order without overlap', () => {
    expect(templateProblem(DEFAULT_TEMPLATE)).toBeNull();
    expect(templateProblem([])).not.toBeNull();
    expect(templateProblem([{ start: '09:00', durationMin: 60 }, { start: '09:30', durationMin: 30 }])).not.toBeNull();
  });
});
