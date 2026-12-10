import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState, ListSkeleton, PageHeader } from '@/components/ui';
import { ProgramDayView, todayIso } from '@/components/programs/ProgramDayView';
import { useTeacherClassroom } from '@/hooks/useTeacherClassroom';

/** The teacher's class program of the day: generate it, change it, tick what was done. */
export function TeacherProgramPage() {
  const { t } = useTranslation();
  const { data: classroom, isLoading } = useTeacherClassroom();
  const [date, setDate] = React.useState(todayIso);

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader title={t('programs.title')} description={classroom ? t('programs.teacherSubtitle', { name: classroom.name }) : t('programs.subtitle')} />
      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : !classroom ? (
        <EmptyState title={t('programs.noClass')} message={t('programs.noClassMessage')} />
      ) : (
        <ProgramDayView classroomId={classroom.id} date={date} onDateChange={setDate} />
      )}
    </div>
  );
}
