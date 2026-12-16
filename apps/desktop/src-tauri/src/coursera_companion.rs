//! Optional browser-level activity integration. Native messaging only; no HTTP server,
//! page scripts, cookies, credentials, DOM extraction, or video verification.
use crate::{learn_store::LearningStore, vault_key};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, io::{self, Read, Write}, path::{Path, PathBuf}, time::{SystemTime, UNIX_EPOCH}};

const MAX_MESSAGE: usize = 16_384;
const MAX_QUEUE: usize = 10_000;
const MAX_AGE: i64 = 7 * 86400;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Activity {
    event_id: String,
    course_key: String,
    start_sec: i64,
    end_sec: i64,
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

fn valid_activity(a: &Activity, current: i64) -> bool {
    a.event_id.len() == 36 && a.event_id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') &&
    a.course_key.len() <= 300 && a.course_key.starts_with("coursera:/learn/") &&
    a.course_key.bytes().all(|b| b.is_ascii_alphanumeric() || b":/-_".contains(&b)) &&
    a.start_sec >= current.saturating_sub(MAX_AGE) && a.end_sec <= current.saturating_add(5) &&
    a.end_sec.checked_sub(a.start_sec).is_some_and(|d| (1..=45).contains(&d))
}

fn companion_dir() -> Result<PathBuf,String> {
    let local = std::env::var_os("LOCALAPPDATA").ok_or("Windows local application data unavailable")?;
    Ok(PathBuf::from(local).join("app.me.desktop").join("coursera_companion"))
}

fn read_sealed(path: &Path) -> Result<Vec<u8>,String> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !meta.file_type().is_file() || meta.len() > 512_000 { return Err("Invalid companion file".into()); }
    vault_key::unseal_companion_bytes(&fs::read(path).map_err(|e| e.to_string())?)
}

fn configured_keys(dir: &Path) -> Vec<String> {
    read_sealed(&dir.join("courses.dpapi")).ok()
        .and_then(|b| serde_json::from_slice::<Vec<String>>(&b).ok()).unwrap_or_default()
}

pub fn is_native_origin(origin: &str) -> bool {
    origin.strip_prefix("chrome-extension://").and_then(|s|s.strip_suffix('/'))
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| (b'a'..=b'p').contains(&b)))
}

fn handle_message(dir: &Path, value: Value) -> Result<Value,String> {
    let keys = configured_keys(dir);
    match value.get("kind").and_then(Value::as_str) {
        Some("list") => {
            if dir.is_dir() { let _ = fs::write(dir.join("heartbeat"), b"connected"); }
            Ok(json!({"ok":true,"keys":keys}))
        },
        Some("record") => {
            let a: Activity = serde_json::from_value(value.get("activity").cloned().ok_or("Missing activity")?)
                .map_err(|_| "Invalid activity")?;
            if !valid_activity(&a,now()) || !keys.contains(&a.course_key) { return Err("Activity not eligible".into()); }
            let queue = dir.join("queue");
            fs::create_dir_all(&queue).map_err(|e|e.to_string())?;
            if fs::read_dir(&queue).map_err(|e|e.to_string())?.take(MAX_QUEUE).count() >= MAX_QUEUE {
                return Err("Activity queue full; open ME. to synchronize".into());
            }
            let final_path = queue.join(format!("{}.dpapi",a.event_id));
            if final_path.exists() { return Ok(json!({"ok":true})); }
            let tmp = queue.join(format!("{}.{}.tmp",a.event_id,std::process::id()));
            let plain = serde_json::to_vec(&a).map_err(|e|e.to_string())?;
            let sealed = vault_key::seal_companion_bytes(&plain)?;
            {
                let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e|e.to_string())?;
                f.write_all(&sealed).and_then(|_|f.sync_all()).map_err(|e|e.to_string())?;
            }
            fs::rename(&tmp,&final_path).map_err(|e|{let _=fs::remove_file(&tmp);e.to_string()})?;
            Ok(json!({"ok":true}))
        },
        _ => Err("Unsupported companion request".into()),
    }
}

/// Called before Tauri startup when Chrome/Edge launches this executable as a native host.
pub fn run_native_host() -> Result<(),String> {
    let dir = companion_dir()?;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    loop {
        let mut length = [0u8;4];
        match input.read_exact(&mut length) {
            Ok(()) => {},
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            Err(e) => return Err(e.to_string()),
        }
        let size = u32::from_le_bytes(length) as usize;
        if size == 0 || size > MAX_MESSAGE { return Err("Invalid native message length".into()); }
        let mut message = vec![0;size];
        input.read_exact(&mut message).map_err(|e|e.to_string())?;
        let reply = serde_json::from_slice::<Value>(&message).map_err(|_|"Invalid JSON".to_string())
            .and_then(|v|handle_message(&dir,v))
            .unwrap_or_else(|_|json!({"ok":false}));
        let bytes = serde_json::to_vec(&reply).map_err(|e|e.to_string())?;
        output.write_all(&(bytes.len() as u32).to_le_bytes())
            .and_then(|_|output.write_all(&bytes)).and_then(|_|output.flush()).map_err(|e|e.to_string())?;
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionStatus { connected: bool, imported: usize }

/// The app is the sole DB writer. Native host only produces DPAPI-sealed event files.
pub fn synchronize(store: &LearningStore, dir: &Path) -> Result<CompanionStatus,String> {
    let _guard = store.lock.lock().map_err(|_|"Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let keys: Vec<String> = {
        let mut stmt = conn.prepare("SELECT normalized_course_key FROM external_courses WHERE status='active' AND normalized_course_key LIKE 'coursera:/learn/%'").map_err(|e|e.to_string())?;
        let rows = stmt.query_map([],|r|r.get(0)).map_err(|e|e.to_string())?;
        rows.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?
    };
    let encoded = serde_json::to_vec(&keys).map_err(|e|e.to_string())?;
    fs::create_dir_all(dir.join("queue")).map_err(|e|e.to_string())?;
    let sealed = vault_key::seal_companion_bytes(&encoded)?;
    let temp = dir.join("courses.tmp");
    fs::write(&temp,sealed).map_err(|e|e.to_string())?;
    let target = dir.join("courses.dpapi");
    if target.exists() { fs::remove_file(&target).map_err(|e|e.to_string())?; }
    fs::rename(&temp,&target).map_err(|e|e.to_string())?;
    let mut processed = Vec::new();
    let mut imported = 0;
    let tx = conn.transaction().map_err(|e|e.to_string())?;
    for entry in fs::read_dir(dir.join("queue")).map_err(|e|e.to_string())?.filter_map(Result::ok)
        .filter(|e|e.path().extension().and_then(|s|s.to_str())==Some("dpapi")).take(1000) {
        let path = entry.path();
        if let Ok(raw) = read_sealed(&path) {
            if let Ok(a) = serde_json::from_slice::<Activity>(&raw) {
                if valid_activity(&a,now()) {
                    let course: Option<String> = tx.query_row("SELECT id FROM external_courses WHERE normalized_course_key=?1 AND status='active'",
                        params![a.course_key],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
                    if let Some(id) = course {
                        imported += tx.execute(
                            "INSERT OR IGNORE INTO coursera_browser_activity(event_id,course_id,start_sec,end_sec)
                             SELECT ?1,?2,?3,?4 WHERE NOT EXISTS
                             (SELECT 1 FROM coursera_browser_activity WHERE start_sec < ?4 AND end_sec > ?3)",
                            params![a.event_id,id,a.start_sec,a.end_sec]).map_err(|e|e.to_string())?;
                    }
                }
            }
        }
        processed.push(path);
    }
    tx.commit().map_err(|e|e.to_string())?;
    for path in processed { let _ = fs::remove_file(path); }
    let connected = fs::metadata(dir.join("heartbeat")).and_then(|m|m.modified()).ok()
        .and_then(|t|t.elapsed().ok()).is_some_and(|d|d.as_secs()<90);
    Ok(CompanionStatus { connected, imported })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Activity {
        Activity {
            event_id: "00000000-0000-4000-8000-000000000001".into(),
            course_key: "coursera:/learn/agentic-ai".into(),
            start_sec: 100_000,
            end_sec: 100_015,
        }
    }
    #[test]
    fn accepts_short_recent_intervals_and_rejects_invalid_inputs() {
        let a=sample();
        assert!(valid_activity(&a,100_020));
        let mut a=sample();a.end_sec=100_046;
        assert!(!valid_activity(&a,100_050));
        let mut a=sample();a.event_id="../escape".into();
        assert!(!valid_activity(&a,100_020));
        let mut a=sample();a.course_key="coursera:/login".into();
        assert!(!valid_activity(&a,100_020));
        assert!(!valid_activity(&sample(),100_005));
        assert!(!valid_activity(&sample(),1_000_000));
    }
    #[test]
    fn native_origin_requires_an_exact_chromium_extension_origin() {
        assert!(is_native_origin("chrome-extension://abcdefghijklmnopabcdefghijklmnop/"));
        assert!(!is_native_origin("https://example.com"));
        assert!(!is_native_origin("chrome-extension://abcdefghijklmnopabcdefghijklmnop/extra"));
        assert!(!is_native_origin("chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz/"));
    }
}
