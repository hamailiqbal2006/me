import React from 'react';
import type { CourseraCourseAggregateDto, CourseraStudySessionDto } from '@me/contracts';
import type { resolveCourseraTodayState } from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';

interface Props {
  readonly course: CourseraCourseAggregateDto;
  readonly todayKey: string;
  readonly todayState: ReturnType<typeof resolveCourseraTodayState>;
  readonly session: CourseraStudySessionDto | null;
  readonly needsAuth: boolean;
  readonly onStart: () => void;
  readonly onSchedule: () => void;
  readonly onCurriculum: () => void;
}

function weekDates(todayKey: string): string[] {
  const start = new Date(todayKey + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
}

export const CourseraTodayPanel: React.FC<Props> = ({
  course, todayKey, todayState, session, needsAuth, onStart, onSchedule, onCurriculum,
}) => {
  const dates = weekDates(todayKey);
  const progress = todayState.dailyProgress;
  const dailyMinutes = Math.round(progress.dailyTargetSeconds / 60);
  const studiedMinutes = Math.floor(progress.eligibleSecondsToday / 60);
  const queue = session?.allocations.length
    ? session.allocations.map((allocation) => ({
      id: allocation.id, title: allocation.lessonTitle, minutes: allocation.allocatedMinutes,
    }))
    : (session?.lessonTitles ?? []).map((title, index) => ({ id: String(index), title, minutes: null }));
  const state = todayState.state;
  const allDone = course.totalLessonsCount > 0
    && course.completedLessonsCount + course.skippedLessonsCount >= course.totalLessonsCount;
  const action = course.totalLessonsCount === 0 ? 'Add curriculum'
    : allDone && !session ? 'View curriculum'
    : needsAuth ? 'Connect Coursera'
    : session?.status === 'running' ? 'Open study'
    : session?.status === 'paused' || session?.status === 'interrupted' ? 'Resume study'
    : session ? 'Start study'
    : state === 'RECOVERY_AVAILABLE' ? 'Recover missed study'
    : course.sessions.length ? 'View schedule' : 'Create study plan';
  const onAction = course.totalLessonsCount === 0 || (allDone && !session) ? onCurriculum
    : needsAuth || session ? onStart : onSchedule;
  const description = allDone && !session ? 'All learning activities are resolved.'
    : state === 'TARGET_ACHIEVED' ? 'Daily target reached.'
    : state === 'REST_DAY' ? 'Today is a rest day.'
    : state === 'RECOVERY_AVAILABLE' ? 'You have missed sessions to reschedule.'
    : state === 'UPCOMING_SESSION' && todayState.session ? `Next session · ${todayState.session.scheduledDateLocal}`
    : !session ? 'No study session planned for today.'
    : session.scheduledDateLocal !== todayKey ? `Resuming session from ${session.scheduledDateLocal}`
    : null;

  return (
    <div className="me-coursera-today-grid">
      <section className="me-coursera-today-main">
        <div className="me-coursera-section-heading">
          <h2>Today's study</h2>
          <span>{new Date(todayKey + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
        </div>
        <div className="me-coursera-today-target"><strong>{dailyMinutes}</strong><span>min</span></div>
        <p className="me-coursera-focus-note">{studiedMinutes} of {dailyMinutes} minutes recorded{description ? ` · ${description}` : ''}</p>
        <div className="me-coursera-today-primary"><MeButton variant="learn" size="md" onClick={onAction}>{action}</MeButton></div>
        {queue.length > 0 && <>
          <div className="me-coursera-section-heading"><h3>Study queue</h3><span>{queue.length} activities</span></div>
          <ol className="me-coursera-study-queue">
            {queue.map((item, index) => <li key={item.id}><span className="me-coursera-index">{String(index + 1).padStart(2, '0')}</span><span>{item.title}</span><small>{item.minutes != null ? `${item.minutes}m` : '—'}</small></li>)}
          </ol>
        </>}
        {todayState.missedSessionsCount > 0 && state !== 'RECOVERY_AVAILABLE' &&
          <button type="button" className="me-coursera-text-button" onClick={onSchedule}>{todayState.missedSessionsCount} missed session(s) · Review schedule</button>}
      </section>
      <aside className="me-coursera-week">
        <div className="me-coursera-section-heading"><h2>This week</h2><span>{dates[0].slice(5)} – {dates[6].slice(5)}</span></div>
        <div className="me-coursera-week-days">
          {dates.map((date) => {
            const sessions = course.sessions.filter((item) => item.scheduledDateLocal === date && item.status !== 'cancelled');
            const done = sessions.length > 0 && sessions.every((item) => item.targetAchieved);
            const missed = sessions.some((item) => item.status === 'missed' || item.isOverdue);
            const partial = sessions.some((item) => item.status === 'partial');
            const minutes = sessions.reduce((sum, item) => sum + item.durationMinutes, 0);
            const label = done ? 'Achieved' : missed ? 'Missed' : partial ? 'Partial target' : minutes ? `${minutes} minutes planned` : 'No session';
            return <div key={date}><span>{new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</span>
              <div className="me-coursera-week-day" data-today={date === todayKey} data-status={done ? 'done' : missed ? 'missed' : partial ? 'partial' : 'planned'}
                aria-label={`${date}: ${label}`} title={label}>{done ? '✓' : missed ? '!' : partial ? '◐' : minutes ? `${minutes}m` : '—'}</div></div>;
          })}
        </div>
        <div className="me-coursera-week-footer"><span>Study days</span><strong>{course.selectedWeekdays.length} / week</strong></div>
        <button type="button" className="me-coursera-text-button" onClick={onSchedule}>View schedule ›</button>
      </aside>
    </div>
  );
};
