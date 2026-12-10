import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma';
import { schoolToday } from '../admin/dashboard.service';
import {
  ageInMonths,
  ageRangeOf,
  DEFAULT_TEMPLATE,
  generateDay,
  templateProblem,
  type Candidate,
  type Slot,
} from './programs.logic';
import type { ActivityInput, ActivityUpdate, LibraryQuery, SlotInput, UpdateItemInput } from './programs.schema';

export class ProgramsServiceError extends Error {
  constructor(
    message: string,
    public statusCode: number = 400,
  ) {
    super(message);
    this.name = 'ProgramsServiceError';
  }
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const asDate = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00.000Z`);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => isoDay(new Date(asDate(day).getTime() + n * 86400000));
/** How far back the history goes when avoiding repeats: about two weeks of class days. */
const HISTORY_DAYS = 14;

const ACTIVITY_SELECT = {
  id: true,
  schoolId: true,
  nameFr: true,
  nameAr: true,
  descriptionFr: true,
  descriptionAr: true,
  goalFr: true,
  goalAr: true,
  materialsFr: true,
  materialsAr: true,
  category: true,
  ageMinMonths: true,
  ageMaxMonths: true,
  durationMin: true,
  place: true,
  pace: true,
  isActive: true,
} satisfies Prisma.ActivitySelect;

const PROGRAM_INCLUDE = {
  items: { orderBy: { position: 'asc' }, include: { activity: { select: ACTIVITY_SELECT } } },
} satisfies Prisma.DailyProgramInclude;

const slotData = (s: Omit<Slot, 'position'> | SlotInput, position: number) => ({
  position,
  start: s.start,
  durationMin: s.durationMin,
  kind: s.kind,
  routine: s.kind === 'routine' ? (s.routine ?? null) : null,
  labelFr: s.labelFr ?? null,
  labelAr: s.labelAr ?? null,
  need: s.kind === 'activity' ? (s.need ?? 'any') : 'any',
});

class ProgramsService {
  // ─── The library ───────────────────────────────────────────────────────────

  /** Kiddoo's activities and the school's own, each saying whose it is and whether the school hides it. */
  async library(schoolId: string, query: LibraryQuery = {}) {
    const where: Prisma.ActivityWhereInput = {
      deletedAt: null,
      OR:
        query.source === 'kiddoo'
          ? [{ schoolId: null, isActive: true }]
          : query.source === 'school'
            ? [{ schoolId }]
            : [{ schoolId: null, isActive: true }, { schoolId }],
    };
    if (query.category) where.category = query.category;
    if (query.age !== undefined) Object.assign(where, { ageMinMonths: { lte: query.age }, ageMaxMonths: { gte: query.age } });
    if (query.search) {
      where.AND = [{ OR: [{ nameFr: { contains: query.search, mode: 'insensitive' } }, { nameAr: { contains: query.search } }] }];
    }
    const [activities, hidden] = await Promise.all([
      prisma.activity.findMany({ where, select: ACTIVITY_SELECT, orderBy: [{ category: 'asc' }, { ageMinMonths: 'asc' }, { nameFr: 'asc' }] }),
      prisma.schoolHiddenActivity.findMany({ where: { schoolId }, select: { activityId: true } }),
    ]);
    const hiddenIds = new Set(hidden.map((h) => h.activityId));
    return activities.map(({ schoolId: owner, ...a }) => ({ ...a, own: owner === schoolId, hidden: hiddenIds.has(a.id) }));
  }

  async createActivity(schoolId: string, input: ActivityInput) {
    return prisma.activity.create({ data: { ...input, schoolId }, select: ACTIVITY_SELECT });
  }

  /** Only the school's own activities change; Kiddoo's are hidden instead. */
  private async ownActivity(schoolId: string, id: string) {
    const activity = await prisma.activity.findFirst({ where: { id, deletedAt: null, OR: [{ schoolId }, { schoolId: null }] } });
    if (!activity) throw new ProgramsServiceError('Activity not found', 404);
    if (activity.schoolId !== schoolId) throw new ProgramsServiceError("Kiddoo's activities cannot be changed: hide it instead", 403);
    return activity;
  }

  async updateActivity(schoolId: string, id: string, input: ActivityUpdate) {
    const current = await this.ownActivity(schoolId, id);
    const min = input.ageMinMonths ?? current.ageMinMonths;
    const max = input.ageMaxMonths ?? current.ageMaxMonths;
    if (min > max) throw new ProgramsServiceError('The minimum age cannot be above the maximum');
    return prisma.activity.update({ where: { id }, data: input, select: ACTIVITY_SELECT });
  }

  /** Set aside, not erased: the programs that used it keep showing it. */
  async deleteActivity(schoolId: string, id: string) {
    await this.ownActivity(schoolId, id);
    await prisma.activity.update({ where: { id }, data: { deletedAt: new Date() } });
    return { id };
  }

  async setHidden(schoolId: string, activityId: string, hidden: boolean) {
    const activity = await prisma.activity.findFirst({ where: { id: activityId, schoolId: null, deletedAt: null } });
    if (!activity) throw new ProgramsServiceError('Only a Kiddoo activity can be hidden', 404);
    if (hidden) {
      await prisma.schoolHiddenActivity.upsert({
        where: { schoolId_activityId: { schoolId, activityId } },
        create: { schoolId, activityId },
        update: {},
      });
    } else {
      await prisma.schoolHiddenActivity.deleteMany({ where: { schoolId, activityId } });
    }
    return { id: activityId, hidden };
  }

  /** What the generator may choose from: active, not hidden by the school. */
  private async candidates(schoolId: string): Promise<Candidate[]> {
    return prisma.activity.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        OR: [{ schoolId }, { schoolId: null, hiddenBy: { none: { schoolId } } }],
      },
      select: { id: true, category: true, ageMinMonths: true, ageMaxMonths: true, durationMin: true, place: true, pace: true },
    });
  }

  // ─── The day template ──────────────────────────────────────────────────────

  /** The school's template, made from the usual nursery day the first time it is asked for. */
  private async schoolTemplate(schoolId: string) {
    const found = await prisma.dayTemplate.findFirst({
      where: { schoolId, classroomId: null },
      include: { slots: { orderBy: { position: 'asc' } } },
    });
    if (found) return found;
    return prisma.dayTemplate.create({
      data: { schoolId, slots: { create: DEFAULT_TEMPLATE.map((s, i) => slotData(s, i)) } },
      include: { slots: { orderBy: { position: 'asc' } } },
    });
  }

  private async classroomOf(schoolId: string, classroomId: string) {
    const classroom = await prisma.classroom.findFirst({
      where: { id: classroomId, schoolId, deletedAt: null },
      select: { id: true, name: true, teacherUserId: true, workingDays: true },
    });
    if (!classroom) throw new ProgramsServiceError('Classroom not found', 404);
    return classroom;
  }

  /** The template a class follows: its own if it has one, the school's otherwise. */
  async template(schoolId: string, classroomId?: string) {
    if (classroomId) {
      await this.classroomOf(schoolId, classroomId);
      const own = await prisma.dayTemplate.findFirst({
        where: { schoolId, classroomId },
        include: { slots: { orderBy: { position: 'asc' } } },
      });
      if (own) return { own: true, slots: own.slots };
    }
    const school = await this.schoolTemplate(schoolId);
    return { own: !classroomId, slots: school.slots };
  }

  /** Saves the school's template, or a class's own (made from scratch the first time). */
  async saveTemplate(schoolId: string, classroomId: string | null, slots: SlotInput[]) {
    const problem = templateProblem(slots);
    if (problem) throw new ProgramsServiceError(problem);
    if (classroomId) await this.classroomOf(schoolId, classroomId);
    const existing = classroomId
      ? await prisma.dayTemplate.findFirst({ where: { schoolId, classroomId } })
      : await this.schoolTemplate(schoolId);
    await prisma.$transaction(async (tx) => {
      const id = existing?.id ?? (await tx.dayTemplate.create({ data: { schoolId, classroomId } })).id;
      await tx.dayTemplateSlot.deleteMany({ where: { templateId: id } });
      await tx.dayTemplateSlot.createMany({ data: slots.map((s, i) => ({ ...slotData(s, i), templateId: id })) });
      await tx.dayTemplate.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    return this.template(schoolId, classroomId ?? undefined);
  }

  /** Back to the school's template. */
  async resetClassTemplate(schoolId: string, classroomId: string) {
    await this.classroomOf(schoolId, classroomId);
    await prisma.dayTemplate.deleteMany({ where: { schoolId, classroomId } });
    return this.template(schoolId, classroomId);
  }

  async settings(schoolId: string) {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { showProgramToParents: true } });
    return { showToParents: !!school?.showProgramToParents };
  }

  async saveSettings(schoolId: string, showToParents: boolean) {
    await prisma.school.update({ where: { id: schoolId }, data: { showProgramToParents: showToParents } });
    return { showToParents };
  }

  // ─── The programs ──────────────────────────────────────────────────────────

  async program(schoolId: string, classroomId: string, date: string = schoolToday()) {
    const classroom = await this.classroomOf(schoolId, classroomId);
    const program = await prisma.dailyProgram.findUnique({
      where: { classroomId_date: { classroomId, date: asDate(date) } },
      include: PROGRAM_INCLUDE,
    });
    return {
      date,
      classroom: { id: classroom.id, name: classroom.name },
      workingDay: this.works(classroom.workingDays, date),
      program,
    };
  }

  private works(workingDays: Prisma.JsonValue, date: string): boolean {
    const days = Array.isArray(workingDays) ? (workingDays as string[]) : [];
    return days.includes(WEEKDAYS[asDate(date).getUTCDay()]);
  }

  /** The class's children's ages on a day. */
  private async ages(classroomId: string, date: string) {
    const enrolled = await prisma.classroomEnrollment.findMany({
      where: { classroomId, child: { isActive: true, deletedAt: null } },
      select: { child: { select: { dateOfBirth: true } } },
    });
    return ageRangeOf(enrolled.map((e) => ageInMonths(e.child.dateOfBirth, asDate(date))));
  }

  /** What the class did before a day: activity → class days ago (1: the last class day before). */
  private async recent(classroomId: string, date: string) {
    const programs = await prisma.dailyProgram.findMany({
      where: { classroomId, date: { lt: asDate(date), gte: asDate(addDays(date, -HISTORY_DAYS)) } },
      orderBy: { date: 'desc' },
      select: { items: { select: { activityId: true } } },
    });
    const recent = new Map<string, number>();
    programs.forEach((p, i) => {
      for (const item of p.items) if (item.activityId && !recent.has(item.activityId)) recent.set(item.activityId, i + 1);
    });
    return recent;
  }

  /**
   * Generates a class's program for a day from its template, replacing a draft. A validated
   * program is replaced only when asked to (`replaceValidated`), and goes back to draft.
   */
  async generate(schoolId: string, classroomId: string, date: string, replaceValidated = false) {
    await this.classroomOf(schoolId, classroomId);
    const existing = await prisma.dailyProgram.findUnique({ where: { classroomId_date: { classroomId, date: asDate(date) } } });
    if (existing?.status === 'validated' && !replaceValidated) {
      throw new ProgramsServiceError('This program is validated: generate it again only on purpose', 409);
    }
    const [{ slots }, candidates, ages, recent] = await Promise.all([
      this.template(schoolId, classroomId),
      this.candidates(schoolId),
      this.ages(classroomId, date),
      this.recent(classroomId, date),
    ]);
    const planned = generateDay({ slots: slots as Slot[], candidates, ages, recent });
    await prisma.$transaction(async (tx) => {
      const program = existing
        ? await tx.dailyProgram.update({ where: { id: existing.id }, data: { status: 'draft', validatedAt: null, validatedById: null } })
        : await tx.dailyProgram.create({ data: { schoolId, classroomId, date: asDate(date) } });
      await tx.dailyProgramItem.deleteMany({ where: { programId: program.id } });
      await tx.dailyProgramItem.createMany({
        data: planned.map((s, i) => ({ ...slotData(s, i), programId: program.id, activityId: s.activityId })),
      });
    });
    return this.program(schoolId, classroomId, date);
  }

  /**
   * The week of a day (Sunday to Saturday): each class day without a program gets one, one day
   * after the other, so a day avoids what the days before it got. Days already planned are kept.
   */
  async generateWeek(schoolId: string, classroomId: string, date: string) {
    const classroom = await this.classroomOf(schoolId, classroomId);
    const sunday = addDays(date, -asDate(date).getUTCDay());
    const days = Array.from({ length: 7 }, (_, i) => addDays(sunday, i)).filter((d) => this.works(classroom.workingDays, d));
    const existing = await prisma.dailyProgram.findMany({
      where: { classroomId, date: { in: days.map(asDate) } },
      select: { date: true },
    });
    const planned = new Set(existing.map((p) => isoDay(p.date)));
    const generated: string[] = [];
    for (const day of days) {
      if (planned.has(day)) continue;
      await this.generate(schoolId, classroomId, day);
      generated.push(day);
    }
    return { days, generated, kept: days.filter((d) => planned.has(d)) };
  }

  private async itemOf(schoolId: string, itemId: string) {
    const item = await prisma.dailyProgramItem.findFirst({
      where: { id: itemId, program: { schoolId } },
      include: { program: { select: { id: true, classroomId: true, date: true, status: true } } },
    });
    if (!item) throw new ProgramsServiceError('Program item not found', 404);
    return item;
  }

  /** The class and day an item belongs to (for the access check). */
  async itemClassroom(schoolId: string, itemId: string) {
    const item = await this.itemOf(schoolId, itemId);
    return { classroomId: item.program.classroomId, date: isoDay(item.program.date) };
  }

  async programClassroom(schoolId: string, programId: string) {
    const program = await prisma.dailyProgram.findFirst({ where: { id: programId, schoolId }, select: { classroomId: true, date: true } });
    if (!program) throw new ProgramsServiceError('Program not found', 404);
    return { classroomId: program.classroomId, date: isoDay(program.date) };
  }

  /** Another activity for one slot, the rest of the day as it is. */
  async regenerateItem(schoolId: string, itemId: string) {
    const item = await this.itemOf(schoolId, itemId);
    if (item.kind !== 'activity') throw new ProgramsServiceError('Only an activity slot can be generated again');
    const date = isoDay(item.program.date);
    const [all, candidates, ages, recent] = await Promise.all([
      prisma.dailyProgramItem.findMany({ where: { programId: item.programId }, orderBy: { position: 'asc' } }),
      this.candidates(schoolId),
      this.ages(item.program.classroomId, date),
      this.recent(item.program.classroomId, date),
    ]);
    const keep = new Map(all.filter((i) => i.id !== item.id && i.kind === 'activity').map((i) => [i.position, i.activityId]));
    // Not the same one again.
    const others = candidates.filter((c) => c.id !== item.activityId);
    const planned = generateDay({ slots: all as Slot[], candidates: others, ages, recent, keep });
    const activityId = planned.find((s) => s.position === item.position)?.activityId ?? null;
    await prisma.dailyProgramItem.update({ where: { id: itemId }, data: { activityId, doneAt: null } });
    return this.program(schoolId, item.program.classroomId, date);
  }

  /** The teacher's changes to a slot: another activity, a note, done or not. */
  async updateItem(schoolId: string, itemId: string, input: UpdateItemInput) {
    const item = await this.itemOf(schoolId, itemId);
    const data: Prisma.DailyProgramItemUncheckedUpdateInput = {};
    if (input.activityId !== undefined) {
      if (item.kind !== 'activity') throw new ProgramsServiceError('Only an activity slot takes an activity');
      if (input.activityId) {
        const ok = await prisma.activity.findFirst({
          where: { id: input.activityId, deletedAt: null, OR: [{ schoolId }, { schoolId: null }] },
          select: { id: true },
        });
        if (!ok) throw new ProgramsServiceError('Activity not found', 404);
      }
      data.activityId = input.activityId;
    }
    if (input.note !== undefined) data.note = input.note || null;
    if (input.done !== undefined) data.doneAt = input.done ? (item.doneAt ?? new Date()) : null;
    await prisma.dailyProgramItem.update({ where: { id: itemId }, data });
    return this.program(schoolId, item.program.classroomId, isoDay(item.program.date));
  }

  async validate(schoolId: string, programId: string, userId: string, validated: boolean) {
    const program = await prisma.dailyProgram.findFirst({ where: { id: programId, schoolId } });
    if (!program) throw new ProgramsServiceError('Program not found', 404);
    await prisma.dailyProgram.update({
      where: { id: programId },
      data: validated ? { status: 'validated', validatedAt: new Date(), validatedById: userId } : { status: 'draft', validatedAt: null, validatedById: null },
    });
    return this.program(schoolId, program.classroomId, isoDay(program.date));
  }

  // ─── The parents ───────────────────────────────────────────────────────────

  /**
   * The validated program of the day of each of the parent's children's classes, when their
   * school shows it to parents. An empty list otherwise (nothing says whether it exists).
   */
  async forMyChildren(parentUserId: string, date: string = schoolToday()) {
    const links = await prisma.parentChildLink.findMany({
      where: { parentUserId, child: { isActive: true, deletedAt: null, school: { showProgramToParents: true } } },
      select: {
        child: {
          select: {
            id: true,
            firstName: true,
            enrollments: { where: { classroom: { deletedAt: null } }, select: { classroomId: true }, orderBy: { enrolledAt: 'desc' }, take: 1 },
          },
        },
      },
    });
    const byClass = new Map<string, { id: string; firstName: string }[]>();
    for (const { child } of links) {
      const classroomId = child.enrollments[0]?.classroomId;
      if (!classroomId) continue;
      byClass.set(classroomId, [...(byClass.get(classroomId) ?? []), { id: child.id, firstName: child.firstName }]);
    }
    if (!byClass.size) return [];
    const programs = await prisma.dailyProgram.findMany({
      where: { classroomId: { in: [...byClass.keys()] }, date: asDate(date), status: 'validated' },
      include: { classroom: { select: { id: true, name: true } }, ...PROGRAM_INCLUDE },
    });
    return programs.map((p) => ({
      date,
      classroom: p.classroom,
      children: byClass.get(p.classroomId) ?? [],
      // Parents see the day, not the team's notes.
      items: p.items.map(({ note: _note, ...i }) => i),
    }));
  }
}

export const programsService = new ProgramsService();
