import { z } from 'zod';
import { isoDateSchema, uuidSchema } from '../../utils/validators';
import { ROUTINES } from './programs.logic';

const CATEGORIES = ['motor', 'language', 'art', 'music', 'sensory', 'autonomy', 'discovery', 'free_play'] as const;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time is written HH:MM');
const text = (max: number) => z.string().trim().max(max).nullable().optional();

// ─── The library ─────────────────────────────────────────────────────────────

const activityFields = z.object({
  nameFr: z.string().trim().min(1).max(120),
  nameAr: z.string().trim().min(1).max(120),
  descriptionFr: text(1000),
  descriptionAr: text(1000),
  goalFr: text(300),
  goalAr: text(300),
  materialsFr: text(300),
  materialsAr: text(300),
  category: z.enum(CATEGORIES),
  ageMinMonths: z.number().int().min(0).max(144),
  ageMaxMonths: z.number().int().min(0).max(144),
  durationMin: z.number().int().min(5).max(240),
  place: z.enum(['indoor', 'outdoor', 'any']),
  pace: z.enum(['calm', 'active']),
  isActive: z.boolean().optional(),
});
const agesInOrder = (a: { ageMinMonths?: number; ageMaxMonths?: number }) =>
  a.ageMinMonths === undefined || a.ageMaxMonths === undefined || a.ageMinMonths <= a.ageMaxMonths;
const AGES = { message: 'The minimum age cannot be above the maximum', path: ['ageMaxMonths'] };

export const createActivitySchema = activityFields.refine(agesInOrder, AGES);
export const updateActivitySchema = activityFields.partial().refine(agesInOrder, AGES);
export const hideActivitySchema = z.object({ hidden: z.boolean() });

export const libraryQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  /** Only what suits a child of this age, in months. */
  age: z.coerce.number().int().min(0).max(144).optional(),
  /** Kiddoo's, the school's own, or both. */
  source: z.enum(['kiddoo', 'school']).optional(),
});

// ─── The day template ────────────────────────────────────────────────────────

const slotSchema = z
  .object({
    start: time,
    durationMin: z.number().int().min(5).max(600),
    kind: z.enum(['routine', 'activity']),
    routine: z.enum(ROUTINES).nullable().optional(),
    labelFr: text(80),
    labelAr: text(80),
    need: z.enum(['any', 'calm', 'active', 'outdoor']).default('any'),
  })
  .refine((s) => s.kind === 'activity' || !!s.routine, { message: 'A routine moment needs its kind', path: ['routine'] })
  .refine((s) => s.routine !== 'custom' || !!(s.labelFr || s.labelAr), { message: 'Name this moment', path: ['labelFr'] });

export const saveTemplateSchema = z.object({ slots: z.array(slotSchema).min(1).max(30) });
export const templateQuerySchema = z.object({ classroomId: uuidSchema.optional() });
export const classroomParamSchema = z.object({ classroomId: uuidSchema });

export const settingsSchema = z.object({ showToParents: z.boolean() });

// ─── The programs ────────────────────────────────────────────────────────────

export const programQuerySchema = z.object({ classroomId: uuidSchema, date: isoDateSchema.optional() });
export const generateSchema = z.object({ classroomId: uuidSchema, date: isoDateSchema, replaceValidated: z.boolean().optional() });
export const generateWeekSchema = z.object({ classroomId: uuidSchema, date: isoDateSchema });
export const updateItemSchema = z.object({
  activityId: uuidSchema.nullable().optional(),
  note: text(500),
  done: z.boolean().optional(),
});
export const validateProgramSchema = z.object({ validated: z.boolean() });
export const myChildrenQuerySchema = z.object({ date: isoDateSchema.optional() });

export type ActivityInput = z.infer<typeof createActivitySchema>;
export type ActivityUpdate = z.infer<typeof updateActivitySchema>;
export type LibraryQuery = z.infer<typeof libraryQuerySchema>;
export type SlotInput = z.infer<typeof slotSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
