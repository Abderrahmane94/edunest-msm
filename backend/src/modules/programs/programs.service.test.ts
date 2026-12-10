import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request } from 'express';

vi.mock('../../lib/prisma', () => {
  const db = {
    activity: { findFirst: vi.fn(), findMany: vi.fn(async () => []), update: vi.fn(), create: vi.fn() },
    schoolHiddenActivity: { findMany: vi.fn(async () => []), upsert: vi.fn(), deleteMany: vi.fn() },
    classroom: { findFirst: vi.fn() },
    classroomEnrollment: { findMany: vi.fn(async () => []) },
    dayTemplate: { findFirst: vi.fn(), create: vi.fn() },
    dailyProgram: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(), update: vi.fn() },
    dailyProgramItem: { findFirst: vi.fn(), findMany: vi.fn(async () => []), update: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    parentChildLink: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) => fn(db));
  return { default: db };
});
vi.mock('../admin/dashboard.service', () => ({ schoolToday: () => '2026-12-10' }));
vi.mock('../substitutions/teaching-access', () => ({ teachesClassroom: vi.fn() }));
vi.mock('../../middleware/permission.middleware', () => ({
  can: vi.fn(),
  requirePermission: () => () => undefined,
  requireAnyPermission: () => () => undefined,
  NOT_ALLOWED_MESSAGE: 'not allowed',
}));

import prisma from '../../lib/prisma';
import { can } from '../../middleware/permission.middleware';
import { teachesClassroom } from '../substitutions/teaching-access';
import { checkClass, Forbidden } from './programs.routes';
import { programsService } from './programs.service';

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as Record<string, Record<string, Fn>>;
const req = (role: string) => ({ user: { userId: 'u1', role, schoolId: 's1' } }) as unknown as Request;
const classroom = { id: 'c1', name: 'Papillons', teacherUserId: 't1', workingDays: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday'] };

beforeEach(() => {
  vi.clearAllMocks();
  db.dailyProgram.findMany.mockReset().mockResolvedValue([]);
  db.parentChildLink.findMany.mockReset().mockResolvedValue([]);
  db.classroom.findFirst.mockResolvedValue(classroom);
  db.dayTemplate.findFirst.mockResolvedValue({ id: 'tpl', slots: [{ position: 0, start: '09:00', durationMin: 45, kind: 'activity', need: 'any' }] });
});

describe('who reaches a class program', () => {
  it("lets a teacher into the class they teach (or replace) that day", async () => {
    (teachesClassroom as Fn).mockResolvedValue(true);
    await expect(checkClass(req('teacher'), 'c1', '2026-12-10', 'edit')).resolves.toBeUndefined();
  });

  it("keeps a teacher out of another class", async () => {
    (teachesClassroom as Fn).mockResolvedValue(false);
    await expect(checkClass(req('teacher'), 'c2', '2026-12-10', 'view')).rejects.toBeInstanceOf(Forbidden);
  });

  it('keeps a teacher out of a class of another school', async () => {
    db.classroom.findFirst.mockResolvedValue(null);
    await expect(checkClass(req('teacher'), 'other', '2026-12-10', 'view')).rejects.toBeInstanceOf(Forbidden);
    expect(teachesClassroom).not.toHaveBeenCalled();
  });

  it("lets the office in by its profile's right on the classes", async () => {
    (can as Fn).mockResolvedValueOnce(true);
    await expect(checkClass(req('administrative'), 'c1', '2026-12-10', 'view')).resolves.toBeUndefined();
    (can as Fn).mockResolvedValueOnce(false);
    await expect(checkClass(req('administrative'), 'c1', '2026-12-10', 'edit')).rejects.toBeInstanceOf(Forbidden);
    expect(can).toHaveBeenLastCalledWith(expect.anything(), 'classes', 'edit');
  });

  it('keeps parents out', async () => {
    await expect(checkClass(req('parent'), 'c1', '2026-12-10', 'view')).rejects.toBeInstanceOf(Forbidden);
  });
});

describe('the library', () => {
  it("does not let a school change Kiddoo's activities", async () => {
    db.activity.findFirst.mockResolvedValue({ id: 'a1', schoolId: null, ageMinMonths: 12, ageMaxMonths: 36 });
    await expect(programsService.updateActivity('s1', 'a1', { nameFr: 'x' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(programsService.deleteActivity('s1', 'a1')).rejects.toMatchObject({ statusCode: 403 });
    expect(db.activity.update).not.toHaveBeenCalled();
  });

  it("refuses ages out of order when only one of them changes", async () => {
    db.activity.findFirst.mockResolvedValue({ id: 'a1', schoolId: 's1', ageMinMonths: 12, ageMaxMonths: 36 });
    await expect(programsService.updateActivity('s1', 'a1', { ageMinMonths: 48 })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("hides only Kiddoo's activities", async () => {
    db.activity.findFirst.mockResolvedValue(null);
    await expect(programsService.setHidden('s1', 'own', true)).rejects.toMatchObject({ statusCode: 404 });
    db.activity.findFirst.mockResolvedValue({ id: 'k1', schoolId: null });
    await programsService.setHidden('s1', 'k1', true);
    expect(db.schoolHiddenActivity.upsert).toHaveBeenCalled();
  });
});

describe('generating', () => {
  it('does not replace a validated program unless asked to', async () => {
    db.dailyProgram.findUnique.mockResolvedValue({ id: 'p1', status: 'validated' });
    await expect(programsService.generate('s1', 'c1', '2026-12-10')).rejects.toMatchObject({ statusCode: 409 });
    expect(db.dailyProgramItem.deleteMany).not.toHaveBeenCalled();
  });

  it('plans only the class days of the week without a program, keeping the others', async () => {
    db.dailyProgram.findMany.mockImplementation(async (args: { where: { date?: { in?: Date[] } } }) =>
      args.where.date?.in ? [{ date: new Date('2026-12-07T00:00:00.000Z') }] : [],
    );
    db.dailyProgram.findUnique.mockResolvedValue(null);
    db.dailyProgram.create.mockResolvedValue({ id: 'new' });
    // 2026-12-10 is a Thursday: its week runs from Sunday the 6th; the class works Sunday to Thursday.
    const week = await programsService.generateWeek('s1', 'c1', '2026-12-10');
    expect(week.days).toEqual(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
    expect(week.kept).toEqual(['2026-12-07']);
    expect(week.generated).toEqual(['2026-12-06', '2026-12-08', '2026-12-09', '2026-12-10']);
    expect(db.dailyProgram.create).toHaveBeenCalledTimes(4);
  });
});

describe('the parents', () => {
  it("shows only validated programs, of their children's classes, without the team's notes", async () => {
    db.parentChildLink.findMany.mockResolvedValueOnce([{ child: { id: 'k1', firstName: 'Adam', enrollments: [{ classroomId: 'c1' }] } }]);
    db.dailyProgram.findMany.mockResolvedValueOnce([
      { classroomId: 'c1', classroom: { id: 'c1', name: 'Papillons' }, items: [{ id: 'i1', note: 'Yanis tired', activity: null }] },
    ]);
    const [day] = await programsService.forMyChildren('parent1', '2026-12-10');
    const query = db.dailyProgram.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({ classroomId: { in: ['c1'] }, status: 'validated' });
    expect(day.children).toEqual([{ id: 'k1', firstName: 'Adam' }]);
    expect(day.items[0]).not.toHaveProperty('note');
  });

  it("asks only for schools that show the program to parents", async () => {
    await programsService.forMyChildren('parent1');
    expect(db.parentChildLink.findMany.mock.calls[0][0].where.child.school).toEqual({ showProgramToParents: true });
    expect(db.dailyProgram.findMany).not.toHaveBeenCalled();
  });
});
