import { invoke } from '@tauri-apps/api/core';
import { epochSecToLocalDate, localDateTimeToEpochSec } from '@me/learn';
import { courseraDayBounds, getCourseraGoalWindow, listCourseraCourses } from '../learn/courseraApi';

export interface PlanBlock {
  id: string;
  title: string;
  category: string;
  startSec: number;
  endSec: number;
  seriesId: string | null;
}

export interface PlanItem extends PlanBlock {
  completed: boolean;
  courseId: string | null;
  sessionId: string | null;
  externalCourseId?: string | null;
  externalSessionId?: string | null;
  courseraSessionStatus?: string | null;
  courseraTargetAchieved?: boolean | null;
  state: string | null;
  lectureEndSec: number | null;
  actualElapsedSec: number;
  verifiedCoverageSec: number;
  dailyGoalDayEndSec?: number;
}

export const listPlanWindow = async (start: number, end: number): Promise<PlanItem[]> => {
  const existing = await invoke<PlanItem[]>('list_plan_window', {start,end});
  try {
    const courses = await listCourseraCourses();
    const now = Date.now()/1000;
    const virtual: PlanItem[] = [];
    for (const course of courses) {
      if (course.status !== 'active') continue;
      const first = epochSecToLocalDate(start,course.timezoneId);
      const last = epochSecToLocalDate(end-1,course.timezoneId);
      const today = epochSecToLocalDate(now,course.timezoneId);
      const dates: string[] = [];
      const cursor = new Date(first+'T00:00:00Z');
      for (let count=0;count<370;count++) {
        const date=cursor.toISOString().slice(0,10);
        if(date>last) break;
        if(date>=course.startDateLocal && !course.restDates?.includes(date) &&
          course.selectedWeekdays.some(d=>d===cursor.getUTCDay())) dates.push(date);
        cursor.setUTCDate(cursor.getUTCDate()+1);
      }
      if(!dates.length) continue;
      const goals = await getCourseraGoalWindow(course.id,dates,course.timezoneId);
      for(const goal of goals) {
        const date=goal.dateLocal;
        const legacy = existing.some(item=>item.externalCourseId===course.id &&
          epochSecToLocalDate(item.startSec,course.timezoneId)===date);
        if(legacy) continue;
        // Unknown historical days are not reported as missed study.
        if(date<today && (!goal.hasSnapshot || (!goal.hasManualReport && goal.estimatedSeconds===0))) continue;
        const bounds=courseraDayBounds(date,course.timezoneId);
        const begins=localDateTimeToEpochSec(date,course.preferredTimeLocal,course.timezoneId);
        const finishes=Math.min(begins+goal.goalSeconds,bounds.dayEndSec);
        if(!Number.isFinite(begins) || finishes<=begins || begins>=end || finishes<=start) continue;
        const complete=goal.studiedSeconds>=goal.goalSeconds;
        virtual.push({
          id:'coursera-goal:'+course.id+':'+date,title:course.title,category:'Learning',
          startSec:begins,endSec:finishes,seriesId:null,completed:complete,courseId:null,sessionId:null,
          externalCourseId:course.id,externalSessionId:null,
          courseraSessionStatus:complete?'completed':null,courseraTargetAchieved:complete,
          state:complete?'completed':null,lectureEndSec:null,actualElapsedSec:goal.studiedSeconds,
          verifiedCoverageSec:0,dailyGoalDayEndSec:bounds.dayEndSec,
        });
      }
    }
    return [...existing,...virtual].sort((a,b)=>a.startSec-b.startSec || a.id.localeCompare(b.id));
  } catch (e) {
    // Do not break personal and YouTube calendar views if the new integration fails.
    console.warn('Unable to load Coursera daily goals',e);
    return existing;
  }
};
export const savePlanBlocks = (blocks: PlanBlock[]) => invoke<void>('save_plan_blocks', {blocks});
export const deletePlanBlock = (id: string) => invoke<void>('delete_plan_block', {id});
export const setPlanCompleted = (id: string, completed: boolean) => invoke<void>('set_plan_block_completed', {id,completed});
export const addPlanElapsed = (id: string, elapsedSec: number) => invoke<void>('add_plan_block_elapsed', {id,elapsedSec});

export const dateKey = (d: Date) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
export const localDate = (key: string) => new Date(key+'T00:00:00');
export const addDays = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate()+days);
export const dayBounds = (d: Date): [number,number] => [Math.floor(addDays(d,0).getTime()/1000), Math.floor(addDays(d,1).getTime()/1000)];
export const weekStart = (d: Date) => addDays(d,-((d.getDay()+6)%7));
export const intersects = (a: {startSec:number;endSec:number},b: {startSec:number;endSec:number}) => a.startSec<b.endSec && b.startSec<a.endSec;
export const timeLabel = (sec: number) => new Date(sec*1000).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
export const clockValue = (sec:number) => {const d=new Date(sec*1000); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
export function startAt(date:string,time:string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('Choose a valid date and time.');
  const d=new Date(date+'T'+time+':00');
  if (!Number.isFinite(d.getTime()) || dateKey(d)!==date || clockValue(d.getTime()/1000)!==time) throw new Error('This local date or time is invalid.');
  return Math.floor(d.getTime()/1000);
}
export function suggestions(date:string,duration:number,items:readonly PlanItem[],excludeId?:string): string[]{
  const result:string[]=[];
  for(let minute=7*60;minute+duration<=23*60;minute+=15){
    const time=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
    let start:number;
    try { start=startAt(date,time); } catch { continue; }
    if(start<Date.now()/1000) continue;
    if(!items.some(item=>item.id!==excludeId && item.dailyGoalDayEndSec===undefined && !(item.courseId && item.completed) && intersects(item,{startSec:start,endSec:start+duration*60}))) result.push(time);
    if(result.length===4)break;
  }
  return result;
}
