use crate::learn_store::LearningStore;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraCourse {
    slug: String,
    title: String,
    course_url: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraBlock {
    id: i64,
    course_slug: String,
    course_title: String,
    title: String,
    lesson_url: String,
    start_sec: i64,
    minutes: i64,
    completed_at_sec: Option<i64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraPlan {
    courses: Vec<CourseraCourse>,
    blocks: Vec<CourseraBlock>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCourseraBlockInput {
    id: Option<i64>,
    course_slug: String,
    title: String,
    lesson_url: String,
    start_sec: i64,
    minutes: i64,
}

const PREFIX: &str = "https://www.coursera.org/learn/";

// Accept only canonical official individual-course URLs. No arbitrary redirect,
// query, fragment, encoded path, credential, alternate port or shell argument.
fn course_slug(url: &str) -> Result<&str, String> {
    let path = url.strip_prefix(PREFIX).ok_or("Use an official Coursera /learn/ URL.")?;
    if path.len() > 1024 || path.is_empty() {
        return Err("Invalid Coursera path.".into());
    }
    let mut parts = path.split('/');
    let slug = parts.next().ok_or("Missing course slug.")?;
    let valid = |s: &str| !s.is_empty() && s.len() <= 180 &&
        s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !valid(slug) || !parts.all(valid) {
        return Err("Invalid Coursera course or lesson path.".into());
    }
    Ok(slug)
}
fn title(raw: &str) -> Result<&str, String> {
    let t = raw.trim();
    if t.is_empty() || t.chars().count() > 160 || t.chars().any(char::is_control) {
        return Err("Enter a title of 1–160 characters.".into());
    }
    Ok(t)
}
fn now_sec() -> Result<i64, String> {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64)
        .map_err(|_| "System clock is invalid.".into())
}
impl LearningStore {
    pub fn list_coursera_plan(&self) -> Result<CourseraPlan, String> {
        let _guard = self.lock.lock().map_err(|_| "Learning store unavailable.")?;
        let conn = self.open_conn()?;
        let mut stmt = conn.prepare("SELECT slug,title,course_url FROM coursera_courses ORDER BY title COLLATE NOCASE,slug").map_err(|e| e.to_string())?;
        let courses = stmt.query_map([], |r| Ok(CourseraCourse {
            slug: r.get(0)?, title: r.get(1)?, course_url: r.get(2)?,
        })).map_err(|e| e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?;
        let mut stmt = conn.prepare("SELECT b.id,b.course_slug,c.title,b.title,b.lesson_url,b.start_sec,b.minutes,b.completed_at_sec FROM coursera_blocks b JOIN coursera_courses c ON c.slug=b.course_slug ORDER BY b.start_sec,b.id").map_err(|e| e.to_string())?;
        let blocks = stmt.query_map([], |r| Ok(CourseraBlock {
            id:r.get(0)?,course_slug:r.get(1)?,course_title:r.get(2)?,title:r.get(3)?,
            lesson_url:r.get(4)?,start_sec:r.get(5)?,minutes:r.get(6)?,completed_at_sec:r.get(7)?,
        })).map_err(|e| e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?;
        Ok(CourseraPlan { courses, blocks })
    }
    pub fn add_coursera_course(&self, url: &str, name: &str) -> Result<(), String> {
        let slug = course_slug(url)?;
        let canonical = format!("{PREFIX}{slug}");
        if url != canonical { return Err("Enter the root course URL.".into()); }
        let name = title(name)?;
        let _guard = self.lock.lock().map_err(|_| "Learning store unavailable.")?;
        let conn = self.open_conn()?;
        let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM coursera_courses WHERE slug=?1)",[slug], |r| r.get(0)).map_err(|e| e.to_string())?;
        if exists { return Err("This Coursera course is already in your library.".into()); }
        conn.execute("INSERT INTO coursera_courses(slug,title,course_url) VALUES(?1,?2,?3)",params![slug,name,canonical]).map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn save_coursera_block(&self, input: SaveCourseraBlockInput) -> Result<(), String> {
        if course_slug(&input.lesson_url)? != input.course_slug { return Err("Lesson must belong to the selected course.".into()); }
        let name = title(&input.title)?;
        if !(30..=240).contains(&input.minutes) { return Err("Schedule 30–240 minutes per study block.".into()); }
        let end = input.start_sec.checked_add(input.minutes * 60).ok_or("Invalid block time.")?;
        if input.start_sec < now_sec()? || end > 4102444800 { return Err("Choose a valid future study time.".into()); }
        let _guard = self.lock.lock().map_err(|_| "Learning store unavailable.")?;
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let exists: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM coursera_courses WHERE slug=?1)",[&input.course_slug], |r| r.get(0)).map_err(|e| e.to_string())?;
        if !exists { return Err("Course not found.".into()); }
        let conflict: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM coursera_blocks WHERE (?3 IS NULL OR id<>?3) AND start_sec < ?2 AND start_sec+minutes*60 > ?1)",params![input.start_sec,end,input.id], |r| r.get(0)).map_err(|e| e.to_string())?;
        if conflict { return Err("This overlaps another Coursera study block.".into()); }
        // Native YouTube reservation includes the exam; do not treat the watch-only end as free time.
        let native_conflict: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM learning_sessions s JOIN learning_plans p ON p.id=s.plan_id JOIN courses c ON c.id=s.course_id WHERE p.is_active=1 AND c.status='active' AND s.state NOT IN ('completed','missed','paused','rescheduled','repair_required') AND CAST(strftime('%s',s.scheduled_start_utc) AS INTEGER) < ?2 AND COALESCE(CAST(strftime('%s',s.reserved_end_utc) AS INTEGER),CAST(strftime('%s',s.scheduled_end_utc) AS INTEGER)+s.exam_duration_sec) > ?1)",params![input.start_sec,end], |r|r.get(0)).map_err(|e|e.to_string())?;
        if native_conflict { return Err("This overlaps an existing ME. learning reservation.".into()); }
        if let Some(id) = input.id {
            let changed = tx.execute("UPDATE coursera_blocks SET title=?1,lesson_url=?2,start_sec=?3,minutes=?4 WHERE id=?5 AND course_slug=?6 AND completed_at_sec IS NULL",params![name,input.lesson_url,input.start_sec,input.minutes,id,input.course_slug]).map_err(|e|e.to_string())?;
            if changed != 1 { return Err("Only an existing unfinished block can be rescheduled.".into()); }
        } else {
            tx.execute("INSERT INTO coursera_blocks(course_slug,title,lesson_url,start_sec,minutes) VALUES(?1,?2,?3,?4,?5)",params![input.course_slug,name,input.lesson_url,input.start_sec,input.minutes]).map_err(|e|e.to_string())?;
        }
        tx.commit().map_err(|e|e.to_string())
    }
    pub fn complete_coursera_block(&self, id: i64, completed: bool) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "Learning store unavailable.")?;
        let conn = self.open_conn()?;
        let start: i64 = conn.query_row("SELECT start_sec FROM coursera_blocks WHERE id=?1",[id], |r|r.get(0)).optional().map_err(|e|e.to_string())?.ok_or("Study block not found.")?;
        let now = now_sec()?;
        if completed && now < start { return Err("A future block cannot be marked studied.".into()); }
        let completed_at = if completed {Some(now)} else {None};
        conn.execute("UPDATE coursera_blocks SET completed_at_sec=CASE WHEN ?1 IS NULL THEN NULL ELSE COALESCE(completed_at_sec,?1) END WHERE id=?2",params![completed_at,id]).map_err(|e|e.to_string())?;
        Ok(())
    }
    pub fn remove_coursera_block(&self, id: i64) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "Learning store unavailable.")?;
        let conn = self.open_conn()?;
        if conn.execute("DELETE FROM coursera_blocks WHERE id=?1 AND completed_at_sec IS NULL",[id]).map_err(|e|e.to_string())? != 1 {
            return Err("Only unfinished study blocks can be removed.".into());
        }
        Ok(())
    }
    pub fn open_coursera_link(&self, url: &str) -> Result<(), String> {
        let slug = course_slug(url)?;
        let _guard = self.lock.lock().map_err(|_| "Learning store unavailable.")?;
        let conn = self.open_conn()?;
        let stored: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM coursera_courses WHERE slug=?1 AND course_url=?2 UNION SELECT 1 FROM coursera_blocks WHERE course_slug=?1 AND lesson_url=?2)",params![slug,url], |r|r.get(0)).map_err(|e|e.to_string())?;
        if !stored { return Err("Only saved Coursera course or lesson links can be opened.".into()); }
        open_in_browser(url)
    }
}

#[cfg(target_os = "windows")]
fn open_in_browser(url: &str) -> Result<(), String> {
    use std::ffi::c_void;
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(hwnd:*mut c_void,operation:*const u16,file:*const u16,parameters:*const u16,directory:*const u16,show_cmd:i32)->isize;
    }
    let wide: Vec<u16> = url.encode_utf16().chain(Some(0)).collect();
    let open: Vec<u16> = "open".encode_utf16().chain(Some(0)).collect();
    // Canonical HTTPS URL, validated above; no shell command or embedded credentials.
    let code = unsafe { ShellExecuteW(std::ptr::null_mut(),open.as_ptr(),wide.as_ptr(),std::ptr::null(),std::ptr::null(),1) };
    if code <= 32 { Err("Windows could not open the default browser.".into()) } else { Ok(()) }
}
#[cfg(not(target_os = "windows"))]
fn open_in_browser(_url:&str)->Result<(),String> { Err("Opening Coursera is supported in ME. for Windows.".into()) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_noncanonical_and_cross_origin_urls() {
        assert_eq!(course_slug("https://www.coursera.org/learn/python/lecture/abC12/intro").unwrap(),"python");
        for url in ["http://www.coursera.org/learn/python","https://coursera.org/learn/python","https://www.coursera.org.evil.test/learn/python","https://www.coursera.org/learn/python/../other","https://www.coursera.org/learn/python?token=secret","https://www.coursera.org/learn/python/%2F","https://www.coursera.org/learn/python/"] {
            assert!(course_slug(url).is_err(), "{url}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn encrypted_v4_upgrade_and_coursera_lifecycle() {
        use std::{fs,path::PathBuf};
        struct Scratch(PathBuf);
        impl Drop for Scratch {
            fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
        }
        let dir = Scratch(std::env::temp_dir().join(format!(
            "me_coursera_{}_{}", std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        )));
        let store = LearningStore::new(&dir.0);
        store.create_course_with_plan_inner(crate::learn_store::tests::sample_course_input(),false).unwrap();
        let start = now_sec().unwrap()+3600;
        let legacy_end = start+1800;
        {
            let conn = store.open_conn().unwrap();
            // Simulate v4 by removing only the empty v5 structures in this private fixture.
            conn.execute_batch("DROP TABLE coursera_blocks; DROP TABLE coursera_courses;
                DELETE FROM schema_migrations WHERE version=5;").unwrap();
            conn.execute("UPDATE learning_sessions SET
                scheduled_start_utc=strftime('%Y-%m-%dT%H:%M:%SZ',?1,'unixepoch'),
                scheduled_end_utc=strftime('%Y-%m-%dT%H:%M:%SZ',?2,'unixepoch'),
                reserved_end_utc=strftime('%Y-%m-%dT%H:%M:%SZ',?3,'unixepoch'),
                state='ready' WHERE id='sess_1'",params![start,start+120,legacy_end]).unwrap();
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);").unwrap();
        }
        drop(store);
        let store = LearningStore::new(&dir.0);
        assert!(store.list_coursera_plan().unwrap().courses.is_empty());
        assert!(fs::read_dir(dir.0.join("backups")).unwrap().any(|e|
            e.unwrap().file_name().to_string_lossy().starts_with("pre_v5_")));
        {
            let conn = store.open_conn().unwrap();
            let existing: String = conn.query_row("SELECT title FROM courses WHERE id='course_rust_1'",
                [], |r| r.get(0)).unwrap();
            assert_eq!(existing,"Rust Async Internals");
            let v: i64 = conn.query_row("SELECT MAX(version) FROM schema_migrations",[],|r|r.get(0)).unwrap();
            assert_eq!(v,5);
            let cipher: String = conn.query_row("PRAGMA cipher_version",[],|r|r.get(0)).unwrap();
            assert!(!cipher.is_empty());
        }
        assert_ne!(&fs::read(&store.db_path).unwrap()[..16], b"SQLite format 3\0");
        let root = "https://www.coursera.org/learn/python";
        let lesson = "https://www.coursera.org/learn/python/lecture/abc/intro";
        store.add_coursera_course(root,"Python").unwrap();
        assert!(store.add_coursera_course(root,"Duplicate").is_err());
        assert!(store.add_coursera_course("https://evil.test/learn/python","Invalid").is_err());
        let input = |id,start_sec,url:&str| SaveCourseraBlockInput {
            id,course_slug:"python".into(),title:"Study Python".into(),
            lesson_url:url.into(),start_sec,minutes:30,
        };
        assert!(store.save_coursera_block(input(None,start+300,lesson)).unwrap_err().contains("existing ME. learning reservation"));
        assert!(store.save_coursera_block(input(None,legacy_end,"https://www.coursera.org/learn/other")).is_err());
        store.save_coursera_block(input(None,legacy_end,lesson)).unwrap();
        assert!(store.save_coursera_block(input(None,legacy_end+60,lesson)).unwrap_err().contains("another Coursera"));
        store.save_coursera_block(input(None,legacy_end+1800,lesson)).unwrap();
        let blocks = store.list_coursera_plan().unwrap().blocks;
        let id = blocks[0].id;
        assert_eq!(blocks.len(),2);
        assert!(store.complete_coursera_block(id,true).is_err());
        assert!(store.open_coursera_link("https://www.coursera.org/learn/python/lecture/unsaved").is_err());
        store.save_coursera_block(input(Some(id),legacy_end+3600,lesson)).unwrap();
        let count_before = store.list_progression_outbox().unwrap().len();
        {
            let conn = store.open_conn().unwrap();
            conn.execute("UPDATE coursera_blocks SET start_sec=?1 WHERE id=?2",params![now_sec().unwrap()-1800,id]).unwrap();
        }
        store.complete_coursera_block(id,true).unwrap();
        assert!(store.remove_coursera_block(id).is_err());
        assert_eq!(store.list_progression_outbox().unwrap().len(),count_before);
        drop(store);
        let store = LearningStore::new(&dir.0);
        let plan = store.list_coursera_plan().unwrap();
        assert_eq!(plan.courses.len(),1);
        assert_eq!(plan.blocks.len(),2);
        assert!(plan.blocks.iter().find(|b| b.id==id).unwrap().completed_at_sec.is_some());
        store.complete_coursera_block(id,false).unwrap();
        store.remove_coursera_block(id).unwrap();
        assert_eq!(store.list_coursera_plan().unwrap().blocks.len(),1);
    }

}
