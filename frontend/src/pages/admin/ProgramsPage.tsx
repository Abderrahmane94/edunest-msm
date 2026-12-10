import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, BookOpen, CalendarClock, Eye, EyeOff, LayoutList, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorAlert,
  Input,
  ListSkeleton,
  PageHeader,
  SearchInput,
  StatusBadge,
  Tabs,
  useConfirm,
} from '@/components/ui';
import { FormField } from '@/components/forms';
import { CategoryBadge, ProgramDayView, ROUTINE_ICON, routineLabel, todayIso } from '@/components/programs/ProgramDayView';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/errorMessage';
import { usePermissions } from '@/lib/roles';
import { useTabParam } from '@/hooks/useTabParam';
import { useClassrooms } from '@/hooks/useClassrooms';
import { useSelectedYear } from '@/hooks/useSelectedYear';
import {
  ACTIVITY_CATEGORIES,
  ROUTINES,
  ageRange,
  endOf,
  localized,
  useDayTemplate,
  useDeleteActivity,
  useHideActivity,
  useLibrary,
  useProgramSettings,
  useResetClassTemplate,
  useSaveActivity,
  useSaveProgramSettings,
  useSaveTemplate,
  type ActivityCategory,
  type ActivityInput,
  type LibraryActivity,
  type TemplateSlot,
} from '@/hooks/usePrograms';

const TABS = ['program', 'template', 'library'] as const;
type Tab = (typeof TABS)[number];
const selectClass = 'h-10 w-full rounded-md border border-border bg-card px-2 text-body text-foreground';

/** The classes' programs of the day, the day template, the activity library. */
export function ProgramsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useTabParam<Tab>(TABS, 'program');
  const { can } = usePermissions();
  const canEdit = can('classes', 'edit');
  const { year } = useSelectedYear();
  const { data: classrooms = [], isLoading } = useClassrooms(year?.id);
  const [classroomId, setClassroomId] = React.useState('');
  // The template tab opens on the school's template ('').
  const [templateClassId, setTemplateClassId] = React.useState('');
  React.useEffect(() => {
    if (!classroomId && classrooms.length) setClassroomId(classrooms[0].id);
  }, [classrooms, classroomId]);

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader title={t('programs.title')} description={t('programs.subtitle')} />
      <Tabs
        items={[
          { value: 'program', label: t('programs.tabs.program'), icon: <CalendarClock className="w-4 h-4" /> },
          { value: 'template', label: t('programs.tabs.template'), icon: <LayoutList className="w-4 h-4" /> },
          { value: 'library', label: t('programs.tabs.library'), icon: <BookOpen className="w-4 h-4" /> },
        ]}
        value={tab}
        onChange={setTab}
        label={t('programs.title')}
      />
      {tab === 'library' ? (
        <LibraryTab canEdit={canEdit} />
      ) : isLoading ? (
        <ListSkeleton rows={5} />
      ) : (
        <>
          {tab === 'template' && canEdit && <ParentsToggle />}
          {tab === 'template' ? (
            <ClassPicker classrooms={classrooms} value={templateClassId} onChange={setTemplateClassId} withSchool />
          ) : (
            classrooms.length > 0 && <ClassPicker classrooms={classrooms} value={classroomId} onChange={setClassroomId} />
          )}
          {tab === 'program' ? (
            classroomId ? (
              <ProgramTab classroomId={classroomId} canEdit={canEdit} />
            ) : (
              <EmptyState title={t('programs.noClasses')} message={t('programs.subtitle')} />
            )
          ) : (
            <TemplateTab classroomId={templateClassId || undefined} canEdit={canEdit} />
          )}
        </>
      )}
    </div>
  );
}

function ClassPicker({ classrooms, value, onChange, withSchool }: { classrooms: { id: string; name: string }[]; value: string; onChange: (id: string) => void; withSchool?: boolean }) {
  const { t } = useTranslation();
  return (
    <label className="flex max-w-sm items-center gap-2 text-body text-text-secondary">
      <span className="shrink-0">{t('programs.class')}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        {withSchool && <option value="">{t('programs.template.school')}</option>}
        {classrooms.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ProgramTab({ classroomId, canEdit }: { classroomId: string; canEdit: boolean }) {
  const [date, setDate] = React.useState(todayIso);
  return <ProgramDayView classroomId={classroomId} date={date} onDateChange={setDate} canEdit={canEdit} />;
}

// ─── Parents ─────────────────────────────────────────────────────────────────

function ParentsToggle() {
  const { t } = useTranslation();
  const { data } = useProgramSettings();
  const save = useSaveProgramSettings();
  const on = !!data?.showToParents;
  return (
    <label className="flex items-start gap-3 rounded-xl border border-border bg-card p-3 cursor-pointer">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--color-accent)]" checked={on} disabled={!data || save.isPending} onChange={(e) => save.mutate({ showToParents: e.target.checked })} />
      <span>
        <span className="block text-body font-medium text-text-heading">{t('programs.parents.label')}</span>
        <span className="block text-caption text-text-secondary">{t('programs.parents.hint')}</span>
      </span>
    </label>
  );
}

// ─── The day template ────────────────────────────────────────────────────────

const blankSlot = (start: string): TemplateSlot => ({ start, durationMin: 30, kind: 'activity', need: 'any', routine: null });

function TemplateTab({ classroomId, canEdit }: { classroomId?: string; canEdit: boolean }) {
  const { t, i18n } = useTranslation();
  const { data, isLoading, isError, error } = useDayTemplate(classroomId);
  const save = useSaveTemplate();
  const reset = useResetClassTemplate();
  const { confirm, dialog } = useConfirm();
  const [slots, setSlots] = React.useState<TemplateSlot[] | null>(null);
  const [saved, setSaved] = React.useState(false);
  React.useEffect(() => {
    setSlots(null);
    setSaved(false);
  }, [classroomId, data]);
  const shown = slots ?? data?.slots ?? [];
  const followsSchool = !!classroomId && data && !data.own;

  const set = (i: number, patch: Partial<TemplateSlot>) => {
    setSaved(false);
    setSlots(shown.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...shown];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setSlots(next);
  };
  const add = () => {
    const last = shown[shown.length - 1];
    setSlots([...shown, blankSlot(last ? endOf(last.start, last.durationMin) : '08:00')]);
  };
  const strip = (s: TemplateSlot): TemplateSlot => ({
    start: s.start,
    durationMin: s.durationMin,
    kind: s.kind,
    routine: s.kind === 'routine' ? s.routine ?? 'custom' : null,
    labelFr: s.labelFr || null,
    labelAr: s.labelAr || null,
    need: s.kind === 'activity' ? s.need : 'any',
  });
  const onSave = () => save.mutate({ classroomId, slots: shown.map(strip) }, { onSuccess: () => setSaved(true) });
  const onReset = async () => {
    if (!classroomId) return;
    if (await confirm({ title: t('programs.template.resetTitle'), description: t('programs.template.resetDescription'), confirmLabel: t('programs.template.reset') })) reset.mutate(classroomId);
  };

  if (isLoading) return <ListSkeleton rows={8} />;
  if (isError) return <ErrorAlert message={errorMessage(error, t)} />;

  return (
    <div className="space-y-3">
      {dialog}
      <p className="text-caption text-text-secondary">
        {!classroomId ? t('programs.template.schoolHint') : followsSchool ? t('programs.template.followsSchool') : t('programs.template.ownHint')}
      </p>
      <ol className="space-y-2">
        {shown.map((s, i) => {
          const Icon = s.kind === 'routine' ? ROUTINE_ICON[s.routine ?? 'custom'] : null;
          return (
            <li key={i} className={cn('rounded-xl border border-border p-3', s.kind === 'routine' ? 'bg-subtle' : 'bg-card')}>
              <div className="flex flex-wrap items-end gap-2">
                <label className="w-[128px] text-caption text-text-secondary">
                  {t('programs.template.start')}
                  <input type="time" value={s.start} disabled={!canEdit} onChange={(e) => set(i, { start: e.target.value })} className={selectClass} dir="ltr" />
                </label>
                <label className="w-[90px] text-caption text-text-secondary">
                  {t('programs.template.duration')}
                  <input type="number" min={5} max={600} step={5} value={s.durationMin} disabled={!canEdit} onChange={(e) => set(i, { durationMin: Number(e.target.value) })} className={selectClass} />
                </label>
                <label className="w-[140px] text-caption text-text-secondary">
                  {t('programs.template.kind')}
                  <select value={s.kind} disabled={!canEdit} onChange={(e) => set(i, e.target.value === 'routine' ? { kind: 'routine', routine: s.routine ?? 'meal' } : { kind: 'activity', need: s.need ?? 'any' })} className={selectClass}>
                    <option value="activity">{t('programs.template.activity')}</option>
                    <option value="routine">{t('programs.template.routine')}</option>
                  </select>
                </label>
                {s.kind === 'routine' ? (
                  <label className="w-[170px] text-caption text-text-secondary">
                    {t('programs.template.moment')}
                    <select value={s.routine ?? 'custom'} disabled={!canEdit} onChange={(e) => set(i, { routine: e.target.value as TemplateSlot['routine'] })} className={selectClass}>
                      {ROUTINES.map((r) => (
                        <option key={r} value={r}>
                          {t(`programs.routine.${r}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="w-[170px] text-caption text-text-secondary">
                    {t('programs.template.need')}
                    <select value={s.need} disabled={!canEdit} onChange={(e) => set(i, { need: e.target.value as TemplateSlot['need'] })} className={selectClass}>
                      {(['any', 'calm', 'active', 'outdoor'] as const).map((n) => (
                        <option key={n} value={n}>
                          {t(`programs.need.${n}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {s.kind === 'routine' && s.routine === 'custom' && (
                  <>
                    <label className="w-[150px] text-caption text-text-secondary">
                      {t('programs.template.labelFr')}
                      <input value={s.labelFr ?? ''} disabled={!canEdit} onChange={(e) => set(i, { labelFr: e.target.value })} className={selectClass} />
                    </label>
                    <label className="w-[150px] text-caption text-text-secondary">
                      {t('programs.template.labelAr')}
                      <input value={s.labelAr ?? ''} disabled={!canEdit} onChange={(e) => set(i, { labelAr: e.target.value })} className={selectClass} dir="rtl" />
                    </label>
                  </>
                )}
                <span className="flex items-center gap-1 pb-2 text-caption text-text-secondary" dir="ltr">
                  {Icon && <Icon className="w-4 h-4" aria-hidden="true" />}
                  {s.start}–{endOf(s.start, s.durationMin)}
                  {s.kind === 'routine' && <span className="ms-1">{routineLabel(s, i18n.language, t)}</span>}
                </span>
                {canEdit && (
                  <span className="ms-auto flex gap-1">
                    <Button type="button" variant="ghost" size="icon" aria-label={t('programs.template.up')} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp className="w-4 h-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" aria-label={t('programs.template.down')} disabled={i === shown.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown className="w-4 h-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" aria-label={t('programs.template.remove')} onClick={() => setSlots(shown.filter((_, j) => j !== i))}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {(save.error || reset.error) && <ErrorAlert message={errorMessage(save.error ?? reset.error, t)} />}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={add}>
            <Plus className="w-4 h-4" />
            {t('programs.template.add')}
          </Button>
          <Button type="button" size="sm" onClick={onSave} disabled={save.isPending || !slots}>
            {followsSchool ? t('programs.template.saveForClass') : t('common.save')}
          </Button>
          {classroomId && data?.own && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void onReset()} disabled={reset.isPending}>
              <RotateCcw className="w-4 h-4" />
              {t('programs.template.reset')}
            </Button>
          )}
          {saved && <span className="text-caption text-success">{t('programs.template.saved')}</span>}
        </div>
      )}
    </div>
  );
}

// ─── The library ─────────────────────────────────────────────────────────────

function LibraryTab({ canEdit }: { canEdit: boolean }) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = React.useState('');
  const [category, setCategory] = React.useState<ActivityCategory | ''>('');
  const [source, setSource] = React.useState<'' | 'kiddoo' | 'school'>('');
  const { data = [], isLoading, isError, error } = useLibrary({ search: search || undefined, category: category || undefined, source: source || undefined });
  const hide = useHideActivity();
  const remove = useDeleteActivity();
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = React.useState<LibraryActivity | 'new' | null>(null);

  const onDelete = async (a: LibraryActivity) => {
    if (await confirm({ title: t('programs.library.deleteTitle', { name: localized(a, i18n.language) }), description: t('programs.library.deleteDescription'), confirmLabel: t('common.delete'), tone: 'danger' })) remove.mutate(a.id);
  };

  return (
    <div className="space-y-3">
      {dialog}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput onSearch={setSearch} placeholder={t('programs.library.search')} className="min-w-[200px] flex-1" />
        <select value={category} onChange={(e) => setCategory(e.target.value as ActivityCategory | '')} className={cn(selectClass, 'w-auto')} aria-label={t('programs.library.category')}>
          <option value="">{t('programs.library.allCategories')}</option>
          {ACTIVITY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`programs.category.${c}`)}
            </option>
          ))}
        </select>
        <select value={source} onChange={(e) => setSource(e.target.value as '' | 'kiddoo' | 'school')} className={cn(selectClass, 'w-auto')} aria-label={t('programs.library.source')}>
          <option value="">{t('programs.library.allSources')}</option>
          <option value="kiddoo">{t('programs.library.kiddoo')}</option>
          <option value="school">{t('programs.library.ours')}</option>
        </select>
        {canEdit && (
          <Button type="button" size="sm" onClick={() => setEditing('new')}>
            <Plus className="w-4 h-4" />
            {t('programs.library.add')}
          </Button>
        )}
      </div>
      <p className="text-caption text-text-secondary">{t('programs.library.count', { count: data.length })}</p>
      {(hide.error || remove.error) && <ErrorAlert message={errorMessage(hide.error ?? remove.error, t)} />}
      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : isError ? (
        <ErrorAlert message={errorMessage(error, t)} />
      ) : data.length === 0 ? (
        <EmptyState icon={<BookOpen className="w-8 h-8" />} title={t('programs.library.none')} message={t('programs.library.noneHint')} />
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {data.map((a) => (
            <li key={a.id} className={cn('rounded-xl border border-border bg-card p-3 space-y-1', a.hidden && 'opacity-60')}>
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body font-semibold text-text-heading">{localized(a, i18n.language)}</span>
                    <CategoryBadge category={a.category} />
                    <StatusBadge variant={a.own ? 'info' : 'neutral'}>{a.own ? t('programs.library.ours') : t('programs.library.kiddoo')}</StatusBadge>
                    {a.hidden && <StatusBadge variant="warning">{t('programs.library.hidden')}</StatusBadge>}
                  </div>
                  <p className="text-caption text-text-secondary">
                    {ageRange(a.ageMinMonths, a.ageMaxMonths, t)} · {t('programs.minutes', { count: a.durationMin })} · {t(`programs.place.${a.place}`)} · {t(`programs.pace.${a.pace}`)}
                  </p>
                </div>
                {canEdit &&
                  (a.own ? (
                    <span className="flex shrink-0 gap-1">
                      <Button type="button" variant="ghost" size="icon" aria-label={t('common.edit')} title={t('common.edit')} onClick={() => setEditing(a)}>
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={t('common.delete')} title={t('common.delete')} onClick={() => void onDelete(a)}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t(a.hidden ? 'programs.library.show' : 'programs.library.hide')}
                      title={t(a.hidden ? 'programs.library.show' : 'programs.library.hide')}
                      onClick={() => hide.mutate({ id: a.id, hidden: !a.hidden })}
                    >
                      {a.hidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </Button>
                  ))}
              </div>
              {localized(a.descriptionFr, a.descriptionAr, i18n.language) && <p className="text-caption text-foreground">{localized(a.descriptionFr, a.descriptionAr, i18n.language)}</p>}
            </li>
          ))}
        </ul>
      )}
      {editing && <ActivityDialog activity={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const emptyActivity: ActivityInput = {
  nameFr: '',
  nameAr: '',
  descriptionFr: '',
  descriptionAr: '',
  goalFr: '',
  goalAr: '',
  materialsFr: '',
  materialsAr: '',
  category: 'art',
  ageMinMonths: 24,
  ageMaxMonths: 72,
  durationMin: 30,
  place: 'indoor',
  pace: 'calm',
};

function ActivityDialog({ activity, onClose }: { activity: LibraryActivity | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [form, setForm] = React.useState<ActivityInput>(() => (activity ? { ...emptyActivity, ...activity } : emptyActivity));
  const save = useSaveActivity();
  const set = <K extends keyof ActivityInput>(k: K, v: ActivityInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const text = (k: keyof ActivityInput, label: string, ar = false, area = false) => (
    <FormField label={label} htmlFor={`act-${k}`} required={k === 'nameFr' || k === 'nameAr'}>
      {area ? (
        <textarea id={`act-${k}`} rows={2} value={(form[k] as string) ?? ''} onChange={(e) => set(k, e.target.value as never)} dir={ar ? 'rtl' : undefined} className="w-full rounded-md border border-border bg-card p-2 text-body text-foreground" />
      ) : (
        <Input id={`act-${k}`} value={(form[k] as string) ?? ''} onChange={(e) => set(k, e.target.value as never)} dir={ar ? 'rtl' : undefined} />
      )}
    </FormField>
  );
  const months = (k: 'ageMinMonths' | 'ageMaxMonths', label: string) => (
    <FormField label={label} htmlFor={`act-${k}`}>
      <Input id={`act-${k}`} type="number" min={0} max={144} value={form[k]} onChange={(e) => set(k, Number(e.target.value))} />
    </FormField>
  );
  const blankToNull = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              {
                ...form,
                id: activity?.id,
                nameFr: form.nameFr.trim(),
                nameAr: form.nameAr.trim(),
                descriptionFr: blankToNull(form.descriptionFr),
                descriptionAr: blankToNull(form.descriptionAr),
                goalFr: blankToNull(form.goalFr),
                goalAr: blankToNull(form.goalAr),
                materialsFr: blankToNull(form.materialsFr),
                materialsAr: blankToNull(form.materialsAr),
              },
              { onSuccess: onClose },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>{activity ? t('programs.library.editTitle') : t('programs.library.addTitle')}</DialogTitle>
          </DialogHeader>
          <div className="mt-3 grid max-h-[65vh] gap-3 overflow-y-auto sm:grid-cols-2">
            {text('nameFr', t('programs.form.nameFr'))}
            {text('nameAr', t('programs.form.nameAr'), true)}
            {text('descriptionFr', t('programs.form.descriptionFr'), false, true)}
            {text('descriptionAr', t('programs.form.descriptionAr'), true, true)}
            {text('goalFr', t('programs.form.goalFr'))}
            {text('goalAr', t('programs.form.goalAr'), true)}
            {text('materialsFr', t('programs.form.materialsFr'))}
            {text('materialsAr', t('programs.form.materialsAr'), true)}
            <FormField label={t('programs.library.category')} htmlFor="act-category">
              <select id="act-category" value={form.category} onChange={(e) => set('category', e.target.value as ActivityCategory)} className={selectClass}>
                {ACTIVITY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`programs.category.${c}`)}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t('programs.form.duration')} htmlFor="act-duration">
              <Input id="act-duration" type="number" min={5} max={240} step={5} value={form.durationMin} onChange={(e) => set('durationMin', Number(e.target.value))} />
            </FormField>
            {months('ageMinMonths', t('programs.form.ageMin'))}
            {months('ageMaxMonths', t('programs.form.ageMax'))}
            <FormField label={t('programs.form.place')} htmlFor="act-place">
              <select id="act-place" value={form.place} onChange={(e) => set('place', e.target.value as ActivityInput['place'])} className={selectClass}>
                {(['indoor', 'outdoor', 'any'] as const).map((p) => (
                  <option key={p} value={p}>
                    {t(`programs.place.${p}`)}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t('programs.form.pace')} htmlFor="act-pace">
              <select id="act-pace" value={form.pace} onChange={(e) => set('pace', e.target.value as ActivityInput['pace'])} className={selectClass}>
                {(['calm', 'active'] as const).map((p) => (
                  <option key={p} value={p}>
                    {t(`programs.pace.${p}`)}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          {save.error && <ErrorAlert message={errorMessage(save.error, t)} />}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
