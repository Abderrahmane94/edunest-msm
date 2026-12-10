import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Baby,
  Bath,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  DoorOpen,
  Home,
  Moon,
  Pencil,
  RefreshCw,
  Sparkles,
  StickyNote,
  Undo2,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorAlert,
  ListSkeleton,
  SearchInput,
  StatusBadge,
  useConfirm,
} from '@/components/ui';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/errorMessage';
import { addDays, dayLabel } from '@/hooks/usePlanning';
import {
  ACTIVITY_CATEGORIES,
  ageRange,
  endOf,
  localized,
  useGenerateProgram,
  useGenerateWeek,
  useLibrary,
  useProgram,
  useRegenerateItem,
  useUpdateItem,
  useValidateProgram,
  type Activity,
  type ActivityCategory,
  type ProgramItem,
} from '@/hooks/usePrograms';

export const CATEGORY_STYLE: Record<ActivityCategory, string> = {
  motor: 'bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300',
  language: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  art: 'bg-pink-100 text-pink-800 dark:bg-pink-500/15 dark:text-pink-300',
  music: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
  sensory: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  autonomy: 'bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300',
  discovery: 'bg-lime-100 text-lime-800 dark:bg-lime-500/15 dark:text-lime-300',
  free_play: 'bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300',
};

export const ROUTINE_ICON: Record<string, LucideIcon> = {
  arrival: DoorOpen,
  snack: Coffee,
  meal: Utensils,
  nap: Moon,
  hygiene: Bath,
  afternoon_snack: Coffee,
  departure: Home,
  custom: Baby,
};

export function CategoryBadge({ category }: { category: ActivityCategory }) {
  const { t } = useTranslation();
  return <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-caption-md font-medium whitespace-nowrap', CATEGORY_STYLE[category])}>{t(`programs.category.${category}`)}</span>;
}

/** What a routine moment is called: its own label for a custom one. */
export function routineLabel(item: { routine?: string | null; labelFr?: string | null; labelAr?: string | null }, language: string, t: (k: string) => string): string {
  const own = localized(item.labelFr, item.labelAr, language);
  return own || t(`programs.routine.${item.routine ?? 'custom'}`);
}

/** A local "YYYY-MM-DD" for today. */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Previous / next day around the date, and a picker. */
export function DayStepper({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const { t, i18n } = useTranslation();
  const today = todayIso();
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button type="button" variant="ghost" size="icon" aria-label={t('programs.previousDay')} title={t('programs.previousDay')} onClick={() => onChange(addDays(date, -1))}>
        <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
      </Button>
      <label className="relative min-w-[170px] text-center text-body font-semibold text-text-heading capitalize cursor-pointer">
        {date === today ? `${t('programs.today')} · ` : ''}
        {dayLabel(date, i18n.language, 'long')}
        <input
          type="date"
          value={date}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className="absolute inset-0 opacity-0 cursor-pointer"
          aria-label={t('programs.pickDay')}
        />
      </label>
      <Button type="button" variant="ghost" size="icon" aria-label={t('programs.nextDay')} title={t('programs.nextDay')} onClick={() => onChange(addDays(date, 1))}>
        <ChevronRight className="w-4 h-4 rtl:rotate-180" />
      </Button>
      {date !== today && (
        <Button type="button" variant="secondary" size="sm" onClick={() => onChange(today)}>
          {t('programs.today')}
        </Button>
      )}
    </div>
  );
}

/**
 * A class's program for a day: the timeline of the day, generating it (the day or the week),
 * another activity for a slot, a note, done, and validating it.
 */
export function ProgramDayView({ classroomId, date, onDateChange, canEdit = true }: { classroomId: string; date: string; onDateChange: (d: string) => void; canEdit?: boolean }) {
  const { t, i18n } = useTranslation();
  const { data, isLoading, isError, error } = useProgram(classroomId, date);
  const generate = useGenerateProgram();
  const generateWeek = useGenerateWeek();
  const validate = useValidateProgram();
  const { confirm, dialog } = useConfirm();
  const [weekMessage, setWeekMessage] = React.useState<string | null>(null);
  const [changing, setChanging] = React.useState<ProgramItem | null>(null);
  const [noting, setNoting] = React.useState<ProgramItem | null>(null);
  const program = data?.program ?? null;
  const validated = program?.status === 'validated';
  const busy = generate.isPending || generateWeek.isPending || validate.isPending;
  const failure = generate.error ?? generateWeek.error ?? validate.error;

  React.useEffect(() => setWeekMessage(null), [classroomId, date]);

  const onGenerate = async () => {
    if (validated && !(await confirm({ title: t('programs.regenerateValidated.title'), description: t('programs.regenerateValidated.description'), confirmLabel: t('programs.regenerate') }))) return;
    if (program && !validated && !(await confirm({ title: t('programs.regenerateDay.title'), description: t('programs.regenerateDay.description'), confirmLabel: t('programs.regenerate') }))) return;
    generate.mutate({ classroomId, date, replaceValidated: validated });
  };

  const onGenerateWeek = () =>
    generateWeek.mutate(
      { classroomId, date },
      {
        onSuccess: (r) =>
          setWeekMessage(
            r.generated.length
              ? t('programs.weekDone', { count: r.generated.length, days: r.generated.map((d) => dayLabel(d, i18n.language)).join(', ') })
              : t('programs.weekNothing'),
          ),
      },
    );

  return (
    <div className="space-y-4">
      {dialog}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DayStepper date={date} onChange={onDateChange} />
        {program && <StatusBadge variant={validated ? 'success' : 'draft'}>{t(validated ? 'programs.status.validated' : 'programs.status.draft')}</StatusBadge>}
      </div>

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => void onGenerate()} disabled={busy}>
            <Sparkles className="w-4 h-4" />
            {program ? t('programs.regenerateDayButton') : t('programs.generateDay')}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onGenerateWeek} disabled={busy}>
            <CalendarRange className="w-4 h-4" />
            {t('programs.generateWeek')}
          </Button>
          {program && (
            <Button type="button" variant={validated ? 'ghost' : 'secondary'} size="sm" disabled={busy} onClick={() => validate.mutate({ id: program.id, validated: !validated })}>
              {validated ? <Undo2 className="w-4 h-4" /> : <Check className="w-4 h-4" />}
              {validated ? t('programs.backToDraft') : t('programs.validate')}
            </Button>
          )}
        </div>
      )}

      {weekMessage && <p className="text-caption text-text-secondary">{weekMessage}</p>}
      {failure && <ErrorAlert message={errorMessage(failure, t)} />}

      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : isError ? (
        <ErrorAlert message={errorMessage(error, t)} />
      ) : !program ? (
        <EmptyState
          icon={<Sparkles className="w-8 h-8" />}
          title={data?.workingDay === false ? t('programs.empty.dayOff') : t('programs.empty.title')}
          message={canEdit ? t('programs.empty.message') : t('programs.empty.readOnly')}
        />
      ) : (
        <ol className="space-y-2">
          {program.items.map((item) => (
            <ItemRow key={item.id} item={item} canEdit={canEdit} onChange={() => setChanging(item)} onNote={() => setNoting(item)} />
          ))}
        </ol>
      )}

      {changing && <ChangeActivityDialog item={changing} onClose={() => setChanging(null)} />}
      {noting && <NoteDialog item={noting} onClose={() => setNoting(null)} />}
    </div>
  );
}

function ItemRow({ item, canEdit, onChange, onNote }: { item: ProgramItem; canEdit: boolean; onChange: () => void; onNote: () => void }) {
  const { t, i18n } = useTranslation();
  const regenerate = useRegenerateItem();
  const update = useUpdateItem();
  const time = (
    <div className="w-[52px] shrink-0 pt-0.5 text-caption tabular-nums text-text-secondary" dir="ltr">
      <div className="font-semibold text-text-heading">{item.start}</div>
      <div>{endOf(item.start, item.durationMin)}</div>
    </div>
  );

  if (item.kind === 'routine') {
    const Icon = ROUTINE_ICON[item.routine ?? 'custom'] ?? Baby;
    return (
      <li className="flex items-center gap-3 rounded-xl px-3 py-2 bg-subtle">
        {time}
        <Icon className="w-4 h-4 shrink-0 text-text-secondary" aria-hidden="true" />
        <span className="text-body text-text-secondary">{routineLabel(item, i18n.language, t)}</span>
      </li>
    );
  }

  const a = item.activity;
  const done = !!item.doneAt;
  return (
    <li className={cn('flex gap-3 rounded-xl border border-border bg-card p-3', done && 'opacity-70')}>
      {time}
      <div className="flex-1 min-w-0 space-y-1">
        {a ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('text-body font-semibold text-text-heading', done && 'line-through')}>{localized(a, i18n.language)}</span>
              <CategoryBadge category={a.category} />
              {item.need !== 'any' && <StatusBadge variant="neutral">{t(`programs.need.${item.need}`)}</StatusBadge>}
            </div>
            {localized(a.descriptionFr, a.descriptionAr, i18n.language) && <p className="text-caption text-text-secondary">{localized(a.descriptionFr, a.descriptionAr, i18n.language)}</p>}
            <div className="flex flex-wrap gap-x-3 text-caption text-text-secondary">
              {localized(a.goalFr, a.goalAr, i18n.language) && (
                <span>
                  <strong className="font-medium">{t('programs.goal')}</strong> {localized(a.goalFr, a.goalAr, i18n.language)}
                </span>
              )}
              {localized(a.materialsFr, a.materialsAr, i18n.language) && (
                <span>
                  <strong className="font-medium">{t('programs.materials')}</strong> {localized(a.materialsFr, a.materialsAr, i18n.language)}
                </span>
              )}
            </div>
          </>
        ) : (
          <p className="text-body text-text-secondary italic">{t('programs.noActivity')}</p>
        )}
        {item.note && (
          <p className="flex items-start gap-1 text-caption text-foreground bg-warning-muted rounded-md px-2 py-1">
            <StickyNote className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
            {item.note}
          </p>
        )}
        {(regenerate.error || update.error) && <p className="text-caption text-danger">{errorMessage(regenerate.error ?? update.error, t)}</p>}
      </div>
      {canEdit && (
        <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-start">
          <Button
            type="button"
            variant={done ? 'secondary' : 'ghost'}
            size="icon"
            aria-pressed={done}
            aria-label={t(done ? 'programs.markNotDone' : 'programs.markDone')}
            title={t(done ? 'programs.markNotDone' : 'programs.markDone')}
            disabled={!a || update.isPending}
            onClick={() => update.mutate({ id: item.id, done: !done })}
          >
            <Check className={cn('w-4 h-4', done && 'text-success')} />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label={t('programs.another')} title={t('programs.another')} disabled={regenerate.isPending} onClick={() => regenerate.mutate(item.id)}>
            <RefreshCw className={cn('w-4 h-4', regenerate.isPending && 'animate-spin')} />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label={t('programs.choose')} title={t('programs.choose')} onClick={onChange}>
            <Pencil className="w-4 h-4" />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label={t('programs.note')} title={t('programs.note')} onClick={onNote}>
            <StickyNote className="w-4 h-4" />
          </Button>
        </div>
      )}
    </li>
  );
}

/** Choose the activity of a slot from the library. */
function ChangeActivityDialog({ item, onClose }: { item: ProgramItem; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = React.useState('');
  const [category, setCategory] = React.useState<ActivityCategory | ''>('');
  const { data = [], isLoading } = useLibrary({ search: search || undefined, category: category || undefined });
  const update = useUpdateItem();
  const choices = data.filter((a) => !a.hidden && a.isActive);
  const pick = (a: Activity) => update.mutate({ id: item.id, activityId: a.id }, { onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('programs.chooseTitle')}</DialogTitle>
          <DialogDescription>{t('programs.chooseSubtitle', { start: item.start, minutes: item.durationMin })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <SearchInput onSearch={setSearch} placeholder={t('programs.library.search')} />
          <select value={category} onChange={(e) => setCategory(e.target.value as ActivityCategory | '')} className="h-10 w-full rounded-md border border-border bg-card px-2 text-body text-foreground" aria-label={t('programs.library.category')}>
            <option value="">{t('programs.library.allCategories')}</option>
            {ACTIVITY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`programs.category.${c}`)}
              </option>
            ))}
          </select>
          <ul className="max-h-[50vh] overflow-y-auto divide-y divide-border rounded-lg border border-border">
            {isLoading ? (
              <li className="p-3 text-caption text-text-secondary">…</li>
            ) : choices.length === 0 ? (
              <li className="p-3 text-caption text-text-secondary">{t('programs.library.none')}</li>
            ) : (
              choices.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => pick(a)} disabled={update.isPending} className={cn('w-full text-start p-3 hover:bg-subtle', a.id === item.activityId && 'bg-accent-muted')}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-body font-medium text-text-heading">{localized(a, i18n.language)}</span>
                      <CategoryBadge category={a.category} />
                    </div>
                    <div className="text-caption text-text-secondary">
                      {ageRange(a.ageMinMonths, a.ageMaxMonths, t)} · {t('programs.minutes', { count: a.durationMin })} · {t(`programs.place.${a.place}`)}
                    </div>
                  </button>
                </li>
              ))
            )}
          </ul>
          {update.error && <ErrorAlert message={errorMessage(update.error, t)} />}
        </div>
        <DialogFooter>
          {item.activityId && (
            <Button type="button" variant="ghost" onClick={() => update.mutate({ id: item.id, activityId: null }, { onSuccess: onClose })}>
              {t('programs.leaveEmpty')}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NoteDialog({ item, onClose }: { item: ProgramItem; onClose: () => void }) {
  const { t } = useTranslation();
  const [note, setNote] = React.useState(item.note ?? '');
  const update = useUpdateItem();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            update.mutate({ id: item.id, note: note.trim() || null }, { onSuccess: onClose });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('programs.noteTitle')}</DialogTitle>
            <DialogDescription>{t('programs.noteHint')}</DialogDescription>
          </DialogHeader>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={4} autoFocus className="mt-3 w-full rounded-md border border-border bg-card p-2 text-body text-foreground" aria-label={t('programs.note')} />
          {update.error && <ErrorAlert message={errorMessage(update.error, t)} />}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
