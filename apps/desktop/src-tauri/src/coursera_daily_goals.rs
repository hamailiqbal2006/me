use crate::learn_store::LearningStore;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyGoal {
    date_local: String,
    goal_seconds: i64,
    reported_seconds: i64,
    estimated_seconds: i64,
    studied_seconds: i64,
    has_snapshot: bool,
    has_manual_report: bool,
}

fn valid_date(date: &str) -> bool {
    let b = date.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' ||
        !b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit()) {
        return false;
    }
    let y = date[..4].parse::<u32>().unwrap_or(0);
    let m = date[5..7].parse::<u32>().unwrap_or(0);
    let d = date[8..].parse::<u32>().unwrap_or(0);
    let days = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) => 29,
        2 => 28,
        _ => 0,
    };
    y > 0 && d > 0 && d <= days
}

pub fn get_goal(store: &LearningStore, course_id: &str, date: &str, day_start_sec: i64, day_end_sec: i64, reported_seconds: Option<i64>) -> Result<DailyGoal, String> {
    if !valid_date(date) || day_start_sec < 0 || day_end_sec > 253402300799 || !day_end_sec.checked_sub(day_start_sec).is_some_and(|d| (79200..=93600).contains(&d)) || reported_seconds.is_some_and(|s| !(0..=86400).contains(&s)) {
        return Err("Invalid learning date or reported study time.".into());
    }
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let minutes: i64 = tx.query_row(
        "SELECT daily_minutes FROM external_courses WHERE id=?1",
        params![course_id], |r| r.get(0)
    ).optional().map_err(|e| e.to_string())?.ok_or("Course not found.")?;
    let existing: Option<(i64,i64,bool)> = tx.query_row(
        "SELECT goal_seconds,reported_seconds,manual_recorded FROM coursera_daily_goal_log WHERE course_id=?1 AND date_local=?2",
        params![course_id,date], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?))
    ).optional().map_err(|e| e.to_string())?;
    let (target, previous, recorded) = existing.unwrap_or((minutes.clamp(15,360)*60,0,false));
    let has_manual = recorded || reported_seconds.is_some();
    let actual = reported_seconds.unwrap_or(previous);
    {
        tx.execute(
            "INSERT INTO coursera_daily_goal_log(course_id,date_local,goal_seconds,reported_seconds,manual_recorded) VALUES(?1,?2,?3,?4,?5)
             ON CONFLICT(course_id,date_local) DO UPDATE SET reported_seconds=excluded.reported_seconds,manual_recorded=excluded.manual_recorded",
            params![course_id,date,target,actual,has_manual]
        ).map_err(|e| e.to_string())?;
    }
    let estimated: i64 = tx.query_row(
        "SELECT COALESCE(SUM(MIN(end_sec,?3)-MAX(start_sec,?2)),0) FROM coursera_browser_activity
         WHERE course_id=?1 AND start_sec < ?3 AND end_sec > ?2",
        params![course_id,day_start_sec,day_end_sec], |r|r.get(0)
    ).map_err(|e|e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(DailyGoal { date_local: date.into(), goal_seconds: target, reported_seconds: actual, estimated_seconds: estimated, studied_seconds: actual.max(estimated), has_snapshot:true, has_manual_report:has_manual })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalDay { date_local:String, day_start_sec:i64, day_end_sec:i64 }

/// Read-only history and calendar projection. Never manufacture historical snapshots.
pub fn read_window(store:&LearningStore, course_id:&str, days:Vec<GoalDay>) -> Result<Vec<DailyGoal>,String> {
    if days.len()>370 {return Err("Learning history window exceeds 370 days.".into());}
    let _guard=store.lock.lock().map_err(|_|"Storage lock poisoned")?;
    let conn=store.open_conn()?;
    let minutes:i64=conn.query_row("SELECT daily_minutes FROM external_courses WHERE id=?1",
        params![course_id],|r|r.get(0)).optional().map_err(|e|e.to_string())?.ok_or("Course not found.")?;
    let mut results=Vec::with_capacity(days.len());
    let mut snapshot=conn.prepare("SELECT goal_seconds,reported_seconds,manual_recorded FROM coursera_daily_goal_log WHERE course_id=?1 AND date_local=?2").map_err(|e|e.to_string())?;
    let mut activity=conn.prepare("SELECT COALESCE(SUM(MIN(end_sec,?3)-MAX(start_sec,?2)),0) FROM coursera_browser_activity WHERE course_id=?1 AND start_sec<?3 AND end_sec>?2").map_err(|e|e.to_string())?;
    for day in days {
        if !valid_date(&day.date_local) || day.day_start_sec<0 || day.day_end_sec>253402300799 ||
            !day.day_end_sec.checked_sub(day.day_start_sec).is_some_and(|d|(79200..=93600).contains(&d)) {return Err("Invalid history date bounds.".into());}
        let row:Option<(i64,i64,bool)>=snapshot.query_row(params![course_id,day.date_local],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional().map_err(|e|e.to_string())?;
        let estimated:i64=activity.query_row(params![course_id,day.day_start_sec,day.day_end_sec],|r|r.get(0)).map_err(|e|e.to_string())?;
        let (target,reported,manual)=row.unwrap_or((minutes.clamp(15,360)*60,0,false));
        results.push(DailyGoal {date_local:day.date_local,goal_seconds:target,reported_seconds:reported,
            estimated_seconds:estimated,studied_seconds:reported.max(estimated),has_snapshot:row.is_some(),has_manual_report:manual});
    }
    Ok(results)
}
