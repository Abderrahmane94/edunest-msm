import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, apiError } from '@/lib/api-client';

export const ACTIVITY_CATEGORIES = ['motor', 'language', 'art', 'music', 'sensory', 'autonomy', 'discovery', 'free_play'] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];
export type ActivityPlace = 'indoor' | 'outdoor' | 'any';
export type ActivityPace = 'calm' | 'active';
export type SlotKind = 'routine' | 'activity';
export type SlotNeed = 'any' | 'calm' | 'active' | 'outdoor';
export const ROUTINES = ['arrival', 'snack', 'meal', 'nap', 'hygiene', 'afternoon_snack', 'departure', 'custom'] as const;
export type Routine = (typeof ROUTINES)[number];

export interface Activity {
  id: string;
  nameFr: string;
  nameAr: string;
  descriptionFr: string | null;
  descriptionAr: string | null;
  goalFr: string | null;
  goalAr: string | null;
  materialsFr: string | null;
  materialsAr: string | null;
  category: ActivityCategory;
  ageMinMonths: number;
  ageMaxMonths: number;
  durationMin: number;
  place: ActivityPlace;
  pace: ActivityPace;
  isActive: boolean;
}

/** In the library: whose it is, and whether the school hides it (Kiddoo's). */
export interface LibraryActivity extends Activity {
  own: boolean;
  hidden: boolean;
}

export interface TemplateSlot {
  start: string;
  durationMin: number;
  kind: SlotKind;
  routine?: Routine | null;
  labelFr?: string | null;
  labelAr?: string | null;
  need: SlotNeed;
}

export interface ProgramItem extends TemplateSlot {
  id: string;
  position: number;
  activityId: string | null;
  activity: Activity | null;
  note?: string | null;
  doneAt: string | null;
}

export interface DailyProgram {
  id: string;
  status: 'draft' | 'validated';
  validatedAt: string | null;
  items: ProgramItem[];
}

export interface ProgramDay {
  date: string;
  classroom: { id: string; name: string };
  /** Whether the class works that day. */
  workingDay: boolean;
  program: DailyProgram | null;
}

export interface ParentProgram {
  date: string;
  classroom: { id: string; name: string };
  children: { id: string; firstName: string }[];
  items: ProgramItem[];
}

export type ActivityInput = Omit<Activity, 'id' | 'isActive'> & { isActive?: boolean };

// ─── Labels ──────────────────────────────────────────────────────────────────

/** The activity's name, description… in the reader's language (the other one when missing). */
export function localized(a: { nameFr: string; nameAr: string }, language: string): string;
export function localized(fr: string | null | undefined, ar: string | null | undefined, language: string): string | null;
export function localized(a: unknown, b: unknown, c?: unknown): string | null {
  if (typeof a === 'object' && a !== null) {
    const x = a as { nameFr: string; nameAr: string };
    return (b as string).startsWith('ar') ? x.nameAr || x.nameFr : x.nameFr || x.nameAr;
  }
  const [fr, ar, language] = [a as string | null, b as string | null, c as string];
  return (language.startsWith('ar') ? ar || fr : fr || ar) ?? null;
}

/** "6 mois – 2 ans" style age range, from months. */
export function ageRange(min: number, max: number, t: (k: string, o?: Record<string, unknown>) => string): string {
  const one = (m: number) => (m < 24 ? t('programs.age.months', { count: m }) : t('programs.age.years', { count: Math.floor(m / 12) }));
  return `${one(min)} – ${one(max)}`;
}

export function endOf(start: string, minutes: number): string {
  const [h, m] = start.split(':').map(Number);
  const total = (h * 60 + m + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// ─── Queries ─────────────────────────────────────────────────────────────────

async function get<T>(path: string, fallback: string): Promise<T> {
  const res = await apiClient.get<T>(path);
  if (!res.success) throw apiError(res.error, fallback);
  return res.data as T;
}

export function useProgram(classroomId: string | undefined, date: string) {
  return useQuery({
    queryKey: ['programs', 'day', classroomId, date],
    enabled: !!classroomId,
    queryFn: () => get<ProgramDay>(`/programs?classroomId=${classroomId}&date=${date}`, 'Failed to load the program'),
  });
}

export function useLibrary(filters: { search?: string; category?: string; source?: 'kiddoo' | 'school' } = {}, enabled = true) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
  return useQuery({
    queryKey: ['programs', 'library', filters],
    enabled,
    queryFn: () => get<LibraryActivity[]>(`/programs/library?${params.toString()}`, 'Failed to load the activities'),
  });
}

export function useDayTemplate(classroomId?: string) {
  return useQuery({
    queryKey: ['programs', 'template', classroomId ?? 'school'],
    queryFn: () =>
      get<{ own: boolean; slots: TemplateSlot[] }>(`/programs/template${classroomId ? `?classroomId=${classroomId}` : ''}`, 'Failed to load the day template'),
  });
}

export function useProgramSettings() {
  return useQuery({
    queryKey: ['programs', 'settings'],
    queryFn: () => get<{ showToParents: boolean }>('/programs/settings', 'Failed to load the settings'),
  });
}

export function useParentPrograms(date: string) {
  return useQuery({
    queryKey: ['programs', 'parent', date],
    queryFn: () => get<ParentProgram[]>(`/programs/my-children?date=${date}`, 'Failed to load the program'),
  });
}

// ─── Changes ─────────────────────────────────────────────────────────────────

function useProgramMutation<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['programs'] });
    },
  });
}

async function send<R>(method: 'post' | 'put' | 'patch' | 'delete', path: string, body: unknown, fallback: string): Promise<R> {
  const res = method === 'delete' ? await apiClient.delete<R>(path) : await apiClient[method]<R>(path, body);
  if (!res.success) throw apiError(res.error, fallback);
  return res.data as R;
}

export const useGenerateProgram = () =>
  useProgramMutation((v: { classroomId: string; date: string; replaceValidated?: boolean }) => send('post', '/programs/generate', v, 'Failed to generate the program'));

export const useGenerateWeek = () =>
  useProgramMutation((v: { classroomId: string; date: string }) =>
    send<{ days: string[]; generated: string[]; kept: string[] }>('post', '/programs/generate-week', v, 'Failed to generate the week'),
  );

export const useRegenerateItem = () => useProgramMutation((id: string) => send('post', `/programs/items/${id}/regenerate`, {}, 'Failed to generate the activity'));

export const useUpdateItem = () =>
  useProgramMutation(({ id, ...body }: { id: string; activityId?: string | null; note?: string | null; done?: boolean }) =>
    send('patch', `/programs/items/${id}`, body, 'Failed to save'),
  );

export const useValidateProgram = () =>
  useProgramMutation(({ id, validated }: { id: string; validated: boolean }) => send('post', `/programs/${id}/validate`, { validated }, 'Failed to validate'));

export const useSaveActivity = () =>
  useProgramMutation(({ id, ...body }: ActivityInput & { id?: string }) =>
    id ? send('put', `/programs/library/${id}`, body, 'Failed to save the activity') : send('post', '/programs/library', body, 'Failed to save the activity'),
  );

export const useDeleteActivity = () => useProgramMutation((id: string) => send('delete', `/programs/library/${id}`, null, 'Failed to delete the activity'));

export const useHideActivity = () =>
  useProgramMutation(({ id, hidden }: { id: string; hidden: boolean }) => send('put', `/programs/library/${id}/hidden`, { hidden }, 'Failed to save'));

export const useSaveTemplate = () =>
  useProgramMutation(({ classroomId, slots }: { classroomId?: string; slots: TemplateSlot[] }) =>
    send('put', classroomId ? `/programs/template/${classroomId}` : '/programs/template', { slots }, 'Failed to save the day template'),
  );

export const useResetClassTemplate = () =>
  useProgramMutation((classroomId: string) => send('delete', `/programs/template/${classroomId}`, null, 'Failed to reset the day template'));

export const useSaveProgramSettings = () =>
  useProgramMutation((v: { showToParents: boolean }) => send('put', '/programs/settings', v, 'Failed to save the settings'));
