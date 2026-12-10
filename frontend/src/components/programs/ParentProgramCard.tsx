import { useTranslation } from 'react-i18next';
import { CalendarClock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CategoryBadge, routineLabel } from '@/components/programs/ProgramDayView';
import { localized, useParentPrograms } from '@/hooks/usePrograms';

/**
 * The day's program of the parent's children's classes, read-only: only once the teacher has
 * validated it, and only when the school shows it to parents (the server says neither otherwise).
 */
export function ParentProgramCards({ date, childId }: { date: string; childId?: string | null }) {
  const { t, i18n } = useTranslation();
  const { data = [] } = useParentPrograms(date);
  const shown = childId ? data.filter((p) => p.children.some((c) => c.id === childId)) : data;
  if (!shown.length) return null;

  return (
    <>
      {shown.map((p) => (
        <article key={p.classroom.id} className="bg-card border border-border rounded-2xl p-5 shadow-[0_1px_3px_rgba(15,23,42,0.06)]" aria-label={t('programs.parent.title', { name: p.classroom.name })}>
          <header className="flex items-center gap-3 mb-3">
            <span className="w-10 h-10 rounded-full bg-accent-muted flex items-center justify-center">
              <CalendarClock className="w-5 h-5 text-primary" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-subsection font-semibold text-text-heading">{t('programs.parent.heading')}</h2>
              <p className="text-caption text-text-secondary truncate">
                {p.classroom.name} · {p.children.map((c) => c.firstName).join(', ')}
              </p>
            </div>
          </header>
          <ol className="space-y-1.5">
            {p.items.map((item) => (
              <li key={item.id} className={cn('flex items-start gap-3 rounded-lg px-2 py-1.5', item.kind === 'activity' && 'bg-subtle')}>
                <span className="w-11 shrink-0 text-caption font-semibold tabular-nums text-text-heading" dir="ltr">
                  {item.start}
                </span>
                {item.kind === 'routine' ? (
                  <span className="text-caption text-text-secondary">{routineLabel(item, i18n.language, t)}</span>
                ) : item.activity ? (
                  <span className="flex-1 min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-body font-medium text-text-heading">{localized(item.activity, i18n.language)}</span>
                      <CategoryBadge category={item.activity.category} />
                    </span>
                    {localized(item.activity.goalFr, item.activity.goalAr, i18n.language) && (
                      <span className="block text-caption text-text-secondary">{localized(item.activity.goalFr, item.activity.goalAr, i18n.language)}</span>
                    )}
                  </span>
                ) : (
                  <span className="text-caption text-text-secondary">{t('programs.parent.activity')}</span>
                )}
              </li>
            ))}
          </ol>
        </article>
      ))}
    </>
  );
}
