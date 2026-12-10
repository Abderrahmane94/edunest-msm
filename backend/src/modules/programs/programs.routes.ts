import { Router, type NextFunction, type Request, type Response } from 'express';
import prisma from '../../lib/prisma';
import { can, requireAnyPermission, requirePermission, NOT_ALLOWED_MESSAGE } from '../../middleware/permission.middleware';
import { rbac } from '../../middleware/rbac.middleware';
import { validate, validateParams, validateQuery } from '../../middleware/validation.middleware';
import { errorResponse, successResponse } from '../../utils/response';
import { idParamSchema } from '../../utils/validators';
import { schoolToday } from '../admin/dashboard.service';
import { teachesClassroom } from '../substitutions/teaching-access';
import {
  classroomParamSchema,
  createActivitySchema,
  generateSchema,
  generateWeekSchema,
  hideActivitySchema,
  libraryQuerySchema,
  myChildrenQuerySchema,
  programQuerySchema,
  saveTemplateSchema,
  settingsSchema,
  templateQuerySchema,
  updateActivitySchema,
  updateItemSchema,
  validateProgramSchema,
  type ActivityInput,
  type ActivityUpdate,
  type LibraryQuery,
  type SlotInput,
  type UpdateItemInput,
} from './programs.schema';
import { programsService, ProgramsServiceError } from './programs.service';

const router = Router();

export class Forbidden extends Error {}

function handle(fn: (req: Request) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(status).json(successResponse(await fn(req)));
    } catch (error) {
      if (error instanceof Forbidden) {
        res.status(403).json(errorResponse('FORBIDDEN', NOT_ALLOWED_MESSAGE));
        return;
      }
      if (error instanceof ProgramsServiceError) {
        res.status(error.statusCode).json(errorResponse(error.statusCode === 409 ? 'CONFLICT' : 'PROGRAM_ERROR', error.message));
        return;
      }
      next(error);
    }
  };
}

const school = (req: Request) => req.user!.schoolId!;

/**
 * Who may read (view) or change (edit) a class's program on a day: its teacher, or whoever replaces
 * them that day; at the office, whoever's profile reaches the classes at that level.
 */
export async function checkClass(req: Request, classroomId: string, date: string, level: 'view' | 'edit') {
  const role = req.user!.role;
  if (role === 'teacher') {
    const classroom = await prisma.classroom.findFirst({ where: { id: classroomId, schoolId: school(req), deletedAt: null }, select: { id: true, teacherUserId: true } });
    if (classroom && (await teachesClassroom(req.user!.userId, classroom, date))) return;
    throw new Forbidden();
  }
  if ((role === 'admin' || role === 'super_admin' || role === 'administrative') && (await can(req, 'classes', level))) return;
  throw new Forbidden();
}

const officeOrTeacher = requireAnyPermission([['classes', 'view']], { alsoRoles: ['teacher'] });
const manage = requirePermission('classes', 'edit');

// ─── The library ─────────────────────────────────────────────────────────────

// GET /api/programs/library?search=&category=&age=&source= — Kiddoo's activities and the school's own
router.get('/library', officeOrTeacher, validateQuery(libraryQuerySchema), handle((req) => programsService.library(school(req), req.query as LibraryQuery)));

// POST /api/programs/library — A school's own activity
router.post('/library', manage, validate(createActivitySchema), handle((req) => programsService.createActivity(school(req), req.body as ActivityInput), 201));

// PUT /api/programs/library/:id — Change one of the school's activities
router.put('/library/:id', manage, validateParams(idParamSchema), validate(updateActivitySchema), handle((req) => programsService.updateActivity(school(req), req.params.id, req.body as ActivityUpdate)));

// DELETE /api/programs/library/:id — Set one of the school's activities aside
router.delete('/library/:id', manage, validateParams(idParamSchema), handle((req) => programsService.deleteActivity(school(req), req.params.id)));

// PUT /api/programs/library/:id/hidden — Hide a Kiddoo activity from the school's programs, or show it again
router.put('/library/:id/hidden', manage, validateParams(idParamSchema), validate(hideActivitySchema), handle((req) => programsService.setHidden(school(req), req.params.id, (req.body as { hidden: boolean }).hidden)));

// ─── The day template and the settings ───────────────────────────────────────

// GET /api/programs/template[?classroomId=] — The school's template, or the one a class follows
router.get('/template', officeOrTeacher, validateQuery(templateQuerySchema), handle((req) => programsService.template(school(req), (req.query as { classroomId?: string }).classroomId)));

// PUT /api/programs/template — The school's template
router.put('/template', manage, validate(saveTemplateSchema), handle((req) => programsService.saveTemplate(school(req), null, (req.body as { slots: SlotInput[] }).slots)));

// PUT /api/programs/template/:classroomId — A class's own template
router.put('/template/:classroomId', manage, validateParams(classroomParamSchema), validate(saveTemplateSchema), handle((req) => programsService.saveTemplate(school(req), req.params.classroomId, (req.body as { slots: SlotInput[] }).slots)));

// DELETE /api/programs/template/:classroomId — The class follows the school's template again
router.delete('/template/:classroomId', manage, validateParams(classroomParamSchema), handle((req) => programsService.resetClassTemplate(school(req), req.params.classroomId)));

// GET /api/programs/settings — Whether parents see the program
router.get('/settings', officeOrTeacher, handle((req) => programsService.settings(school(req))));

// PUT /api/programs/settings — The director's choice
router.put('/settings', manage, validate(settingsSchema), handle((req) => programsService.saveSettings(school(req), (req.body as { showToParents: boolean }).showToParents)));

// ─── The parents ─────────────────────────────────────────────────────────────

// GET /api/programs/my-children?date= — The validated program of the day of the parent's children's classes
router.get('/my-children', rbac(['parent']), validateQuery(myChildrenQuerySchema), handle((req) => programsService.forMyChildren(req.user!.userId, (req.query as { date?: string }).date)));

// ─── The programs ────────────────────────────────────────────────────────────

// GET /api/programs?classroomId=&date= — A class's program for a day (null if none yet)
router.get(
  '/',
  officeOrTeacher,
  validateQuery(programQuerySchema),
  handle(async (req) => {
    const { classroomId, date = schoolToday() } = req.query as { classroomId: string; date?: string };
    await checkClass(req, classroomId, date, 'view');
    return programsService.program(school(req), classroomId, date);
  }),
);

// POST /api/programs/generate — Generate (or generate again) a class's day
router.post(
  '/generate',
  officeOrTeacher,
  validate(generateSchema),
  handle(async (req) => {
    const { classroomId, date, replaceValidated } = req.body as { classroomId: string; date: string; replaceValidated?: boolean };
    await checkClass(req, classroomId, date, 'edit');
    return programsService.generate(school(req), classroomId, date, replaceValidated);
  }),
);

// POST /api/programs/generate-week — Every class day of the week without a program gets one
router.post(
  '/generate-week',
  officeOrTeacher,
  validate(generateWeekSchema),
  handle(async (req) => {
    const { classroomId, date } = req.body as { classroomId: string; date: string };
    // A teacher plans the week of their own class (not one they only replace today).
    await checkClass(req, classroomId, date, 'edit');
    return programsService.generateWeek(school(req), classroomId, date);
  }),
);

// POST /api/programs/items/:id/regenerate — Another activity for one slot
router.post(
  '/items/:id/regenerate',
  officeOrTeacher,
  validateParams(idParamSchema),
  handle(async (req) => {
    const { classroomId, date } = await programsService.itemClassroom(school(req), req.params.id);
    await checkClass(req, classroomId, date, 'edit');
    return programsService.regenerateItem(school(req), req.params.id);
  }),
);

// PATCH /api/programs/items/:id — Another activity, a note, done
router.patch(
  '/items/:id',
  officeOrTeacher,
  validateParams(idParamSchema),
  validate(updateItemSchema),
  handle(async (req) => {
    const { classroomId, date } = await programsService.itemClassroom(school(req), req.params.id);
    await checkClass(req, classroomId, date, 'edit');
    return programsService.updateItem(school(req), req.params.id, req.body as UpdateItemInput);
  }),
);

// POST /api/programs/:id/validate — Validate the day (parents may then see it), or back to draft
router.post(
  '/:id/validate',
  officeOrTeacher,
  validateParams(idParamSchema),
  validate(validateProgramSchema),
  handle(async (req) => {
    const { classroomId, date } = await programsService.programClassroom(school(req), req.params.id);
    await checkClass(req, classroomId, date, 'edit');
    return programsService.validate(school(req), req.params.id, req.user!.userId, (req.body as { validated: boolean }).validated);
  }),
);

export default router;
