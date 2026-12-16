use crate::learn_store::LearningStore;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanBlock {
    id: String,
    title: String,
    category: String,
    start_sec: i64,
    end_sec: i64,
    series_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanItem {
    id: String,
    title: String,
    category: String,
    start_sec: i64,
    end_sec: i64,
    pub(crate) completed: bool,
    series_id: Option<String>,
    course_id: Option<String>,
    session_id: Option<String>,
    pub(crate) external_course_id: Option<String>,
    pub(crate) external_session_id: Option<String>,
    pub(crate) coursera_session_status: Option<String>,
    pub(crate) coursera_target_achieved: Option<bool>,
    state: Option<String>,
    lecture_end_sec: Option<i64>,
    pub(crate) actual_elapsed_sec: u64,
    verified_coverage_sec: u64,
}

pub(crate) fn personal_conflict(conn: &Connection, start: i64, end: i64, id: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT title FROM plan_blocks WHERE id != ?1 AND start_sec < ?3 AND end_sec > ?2 LIMIT 1",
        params![id, start, end], |r| r.get(0)
    ).optional().map_err(|e| e.to_string())
}

pub(crate) fn study_conflict(conn: &Connection, start: i64, end: i64) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT COALESCE(c.short_title,c.title) FROM learning_sessions s JOIN courses c ON c.id=s.course_id
         WHERE c.status='active' AND s.state!='completed'
           AND unixepoch(s.scheduled_start_utc) < ?2
           AND MAX(COALESCE(unixepoch(s.reserved_end_utc),unixepoch(s.scheduled_end_utc)),
                   unixepoch(s.scheduled_end_utc)+s.exam_duration_sec) > ?1 LIMIT 1",
        params![start,end], |r| r.get(0)
    ).optional().map_err(|e| e.to_string())
}

pub fn list_window(store: &LearningStore, start: i64, end: i64) -> Result<Vec<PlanItem>, String> {
    if end <= start || start < 0 || end > 253402300799 || end-start > 370*86400 { return Err("Invalid calendar range.".into()); }
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn = store.open_conn()?;
    let mut personal = conn.prepare(
        "SELECT pb.id, pb.title, pb.category, pb.start_sec, pb.end_sec, pb.completed, pb.series_id, pb.actual_elapsed_sec,
                es.course_id, es.id, es.status, es.target_achieved
         FROM plan_blocks pb
         LEFT JOIN external_course_sessions es ON es.plan_block_id = pb.id
         WHERE pb.start_sec < ?2 AND pb.end_sec > ?1"
    ).map_err(|e| e.to_string())?;
    let mut items = personal.query_map(params![start,end], |r| {
        let sess_status: Option<String> = r.get(10)?;
        let target_achieved: Option<i64> = r.get(11)?;
        Ok(PlanItem {
            id:r.get(0)?, title:r.get(1)?, category:r.get(2)?, start_sec:r.get(3)?, end_sec:r.get(4)?,
            completed:r.get(5)?, series_id:r.get(6)?, course_id:None, session_id:None,
            external_course_id:r.get(8)?, external_session_id:r.get(9)?,
            coursera_session_status:sess_status,
            coursera_target_achieved:target_achieved.map(|v| v > 0),
            state:None, lecture_end_sec:None,
            actual_elapsed_sec:r.get::<_, i64>(7)?.max(0) as u64, verified_coverage_sec:0
        })
    }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?;
    let mut study = conn.prepare(
        "SELECT s.id, COALESCE(c.short_title,c.title), unixepoch(s.scheduled_start_utc),
                MAX(COALESCE(unixepoch(s.reserved_end_utc),unixepoch(s.scheduled_end_utc)),unixepoch(s.scheduled_end_utc)+s.exam_duration_sec),
                s.state,c.id,unixepoch(s.scheduled_end_utc),s.actual_elapsed_sec,s.verified_coverage_sec
         FROM learning_sessions s JOIN courses c ON c.id=s.course_id
         WHERE (c.status='active' OR s.state='completed')
           AND unixepoch(s.scheduled_start_utc) < ?2
           AND MAX(COALESCE(unixepoch(s.reserved_end_utc),unixepoch(s.scheduled_end_utc)),unixepoch(s.scheduled_end_utc)+s.exam_duration_sec) > ?1"
    ).map_err(|e| e.to_string())?;
    let learning = study.query_map(params![start,end], |r| {
        let state:String=r.get(4)?;
        let session:String=r.get(0)?;
        Ok(PlanItem { id:format!("study:{session}"), title:r.get(1)?, category:"Learning".into(),
            start_sec:r.get(2)?, end_sec:r.get(3)?, completed:state=="completed", series_id:None,
            course_id:Some(r.get(5)?), session_id:Some(session),
            external_course_id:None, external_session_id:None,
            coursera_session_status:None, coursera_target_achieved:None,
            state:Some(state), lecture_end_sec:Some(r.get(6)?),
            actual_elapsed_sec:r.get::<_, i64>(7)?.max(0) as u64,
            verified_coverage_sec:r.get::<_, i64>(8)?.max(0) as u64 })
    }).map_err(|e| e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?;
    items.extend(learning);
    items.sort_by_key(|item| (item.start_sec,item.id.clone()));
    Ok(items)
}

pub fn save_blocks(store: &LearningStore, blocks: Vec<PlanBlock>) -> Result<(), String> {
    if blocks.is_empty() || blocks.len()>366 { return Err("Choose between 1 and 366 occurrences.".into()); }
    let mut seen=HashSet::new();
    for block in &blocks {
        if block.id.is_empty() || block.id.len()>120 || !seen.insert(block.id.clone()) ||
            block.title.trim().is_empty() || block.title.chars().count()>160 ||
            block.category.trim().is_empty() || block.category.chars().count()>64 ||
            block.start_sec<0 || block.end_sec>253402300799 || block.end_sec<=block.start_sec ||
            block.end_sec-block.start_sec>86400 ||
            block.series_id.as_ref().is_some_and(|s|s.is_empty() || s.len()>120) {
            return Err("Invalid activity details or duration (maximum 24 hours).".into());
        }
    }
    let _guard=store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn=store.open_conn()?;
    let tx=conn.transaction().map_err(|e| e.to_string())?;
    for block in blocks {
        if let Some(title)=personal_conflict(&tx,block.start_sec,block.end_sec,&block.id)? {
            return Err(format!("Activity overlaps {title}. Choose another time."));
        }
        if let Some(title)=study_conflict(&tx,block.start_sec,block.end_sec)? {
            return Err(format!("Activity overlaps {title}, including exam time. Choose another time."));
        }
        tx.execute("INSERT INTO plan_blocks(id,title,category,start_sec,end_sec,series_id) VALUES(?1,?2,?3,?4,?5,?6)
            ON CONFLICT(id) DO UPDATE SET title=excluded.title,category=excluded.category,start_sec=excluded.start_sec,end_sec=excluded.end_sec,series_id=excluded.series_id",
            params![block.id,block.title.trim(),block.category.trim(),block.start_sec,block.end_sec,block.series_id]
        ).map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

pub fn add_elapsed(store:&LearningStore,id:&str,elapsed_sec:i64)->Result<(),String>{
    if id.is_empty() || id.len()>120 || !(1..=60).contains(&elapsed_sec) {
        return Err("Tracked time updates must be between 1 and 60 seconds.".into());
    }
    let _guard=store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn=store.open_conn()?;
    let changed=conn.execute(
        "UPDATE plan_blocks SET actual_elapsed_sec=actual_elapsed_sec+?2 WHERE id=?1 AND completed=0",
        params![id,elapsed_sec]
    ).map_err(|e|e.to_string())?;
    if changed!=1 { return Err("Activity not found or already completed.".into()); }
    Ok(())
}

pub fn delete_block(store:&LearningStore,id:&str)->Result<(),String>{
    let _guard=store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn=store.open_conn()?;
    if conn.execute("DELETE FROM plan_blocks WHERE id=?1",params![id]).map_err(|e|e.to_string())?!=1 {return Err("Activity not found.".into());}
    Ok(())
}

pub fn set_completed(store:&LearningStore,id:&str,completed:bool)->Result<(),String>{
    let _guard=store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn=store.open_conn()?;
    if conn.execute("UPDATE plan_blocks SET completed=?2 WHERE id=?1",params![id,completed]).map_err(|e|e.to_string())?!=1 {return Err("Activity not found.".into());}
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn activities_persist_reject_overlap_and_rollback_batch() {
        let dir=std::env::temp_dir().join(format!("me_plan_{}",std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let store=LearningStore::new(&dir);
        let block=|id:&str,start:i64,end:i64|PlanBlock{id:id.into(),title:id.into(),category:"Work".into(),start_sec:start,end_sec:end,series_id:None};
        save_blocks(&store,vec![block("a",1800000000,1800001800)]).unwrap();
        assert!(save_blocks(&store,vec![block("b",1800001800,1800003600),block("c",1800000100,1800000200)]).is_err());
        assert_eq!(list_window(&store,1799990000,1800010000).unwrap().len(),1);
        save_blocks(&store,vec![block("b",1800001800,1800003600)]).unwrap();
        set_completed(&store,"a",true).unwrap();
        assert!(list_window(&store,1799990000,1800010000).unwrap()[0].completed);
        drop(store);
        let store=LearningStore::new(&dir);
        assert_eq!(list_window(&store,1799990000,1800010000).unwrap().len(),2);
        delete_block(&store,"b").unwrap();
        assert_eq!(list_window(&store,1799990000,1800010000).unwrap().len(),1);
        drop(store);
        let _=std::fs::remove_dir_all(dir);
    }

    #[test]
    fn tracked_time_persists_and_stops_after_completion() {
        let dir=std::env::temp_dir().join(format!("me_plan_time_{}",std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let store=LearningStore::new(&dir);
        let block=PlanBlock{id:"timed".into(),title:"Timed task".into(),category:"Work".into(),start_sec:1800000000,end_sec:1800001800,series_id:None};
        save_blocks(&store,vec![block]).unwrap();
        assert!(add_elapsed(&store,"timed",0).is_err());
        assert!(add_elapsed(&store,"timed",61).is_err());
        add_elapsed(&store,"timed",15).unwrap();
        add_elapsed(&store,"timed",5).unwrap();
        let items=list_window(&store,1799990000,1800010000).unwrap();
        assert_eq!(items[0].actual_elapsed_sec,20);
        assert_eq!(items[0].verified_coverage_sec,0);
        set_completed(&store,"timed",true).unwrap();
        assert!(add_elapsed(&store,"timed",5).is_err());
        drop(store);
        let store=LearningStore::new(&dir);
        let items=list_window(&store,1799990000,1800010000).unwrap();
        assert_eq!(items[0].actual_elapsed_sec,20);
        assert!(items[0].completed);
        drop(store);
        let _=std::fs::remove_dir_all(dir);
    }
}
