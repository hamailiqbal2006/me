import type { LearningCourseAggregate, ScheduledLearningSession } from '@me/contracts';

export function sessionReservationEnd(session: ScheduledLearningSession): number {
  return Math.max(Date.parse(session.reservedEndUtc ?? session.scheduledEndUtc), Date.parse(session.scheduledEndUtc) + (session.examDurationSec ?? 900)*1000);
}

export function dashboardCivilDate(now: number, timezoneId: string): string {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezoneId,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));
 return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value??'').join('-');
}

export function courseDashboardSlot(course: LearningCourseAggregate, now: number): {session?: ScheduledLearningSession; rank: number; time: number; completedToday: boolean; completedSession?: ScheduledLearningSession} {
  const today = dashboardCivilDate(now,course.timezoneId);
  const sorted=[...course.sessions].sort((a,b)=>Date.parse(a.scheduledStartUtc)-Date.parse(b.scheduledStartUtc));
  const pending=sorted.filter(s=>s.state!=='completed');
  const live=pending.find(s=>Date.parse(s.scheduledStartUtc)<=now&&sessionReservationEnd(s)>now);
  const upcoming=pending.find(s=>Date.parse(s.scheduledStartUtc)>now);
  const overdue=pending.filter(s=>sessionReservationEnd(s)<=now).at(-1);
  const daily=sorted.filter(s=>s.scheduledDateLocal===today);
  const completedToday=daily.length>0&&daily.every(s=>s.state==='completed');
  const completed=completedToday?daily.at(-1):sorted.filter(s=>s.state==='completed').at(-1);
  // After a reservation expires, keep unfinished work accessible, but promote the next scheduled block.
  const session=live??upcoming??overdue??completed;
  const rank=course.status!=='active'?5:live?0:upcoming?.scheduledDateLocal===today?1:upcoming?2:overdue?3:4;
  return {session,rank,time:session?Date.parse(session.scheduledStartUtc):Infinity,completedToday,completedSession:completedToday||course.status==='completed'?completed:undefined};
}
export function orderDashboardCourses(courses: readonly LearningCourseAggregate[], now: number): LearningCourseAggregate[] {
  return courses.map(course=>({course,slot:courseDashboardSlot(course,now)})).sort((a,b)=>a.slot.rank-b.slot.rank||a.slot.time-b.slot.time||a.course.id.localeCompare(b.course.id)).map(x=>x.course);
}
