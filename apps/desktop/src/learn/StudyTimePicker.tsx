import React from 'react';
import { formatStudyTime12h } from '@me/learn';
import './learnStudio.css';

export function StudyTimePicker({value,onChange,label='Study time'}:{value:string;onChange:(value:string)=>void;label?:string}) {
  const [h,m]=value.split(':').map(Number);
  const hour=Number.isInteger(h)?h:19;
  const minute=Number.isInteger(m)?m:30;
  const update=(nextHour:number,nextMinute:number)=>onChange(String(nextHour).padStart(2,'0')+':'+String(nextMinute).padStart(2,'0'));
  return <div className="me-time-picker" role="group" aria-label={label+' '+formatStudyTime12h(value)}>
    <select aria-label={label+' hour'} value={hour%12||12} onChange={e=>update(Number(e.target.value)%12+(hour>=12?12:0),minute)}>
      {Array.from({length:12},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}
    </select>
    <span aria-hidden="true">:</span>
    <select aria-label={label+' minute'} value={minute} onChange={e=>update(hour,Number(e.target.value))}>
      {Array.from({length:60},(_,i)=><option key={i} value={i}>{String(i).padStart(2,'0')}</option>)}
    </select>
    <select aria-label={label+' AM or PM'} value={hour>=12?'PM':'AM'} onChange={e=>update(hour%12+(e.target.value==='PM'?12:0),minute)}>
      <option>AM</option><option>PM</option>
    </select>
  </div>;
}
