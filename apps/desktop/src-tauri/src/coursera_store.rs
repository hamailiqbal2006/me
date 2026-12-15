use crate::learn_store::LearningStore;
use crate::plan_store::{personal_conflict, study_conflict};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static ID_SEQ: AtomicU64 = AtomicU64::new(1);

fn new_entity_id(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{prefix}_{nanos:x}_{seq:x}")
}

fn unix_to_utc_iso(sec: i64) -> String {
    // Howard Hinnant civil-from-days algorithm in pure std
    let z = sec.div_euclid(86_400) + 719_468;
    let rem = sec.rem_euclid(86_400);
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    let hh = rem / 3600;
    let mm = (rem % 3600) / 60;
    let ss = rem % 60;
    format!("{year:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}Z")
}

fn now_utc_iso() -> String {
    unix_to_utc_iso(current_epoch_sec())
}

const VALID_LESSON_TYPES: &[&str] = &["video", "reading", "quiz", "assignment", "lab", "other"];
const VALID_PROGRESS_STATES: &[&str] = &["not_started", "in_progress", "completed", "skipped"];
const VALID_COURSE_STATES: &[&str] = &["active", "paused", "completed", "archived"];
const TRACKING_PARAMS: &[&str] = &["utm_", "trk", "fbclid", "gclid", "mc_", "ref", "referrer"];
const DISALLOWED_PATHS: &[&str] = &["/login", "/signup", "/register", "/account", "/payments", "/cart", "/checkout", "/oauth"];
const COURSE_PATH_PREFIXES: &[&str] = &[
    "/learn/",
    "/specializations/",
    "/professional-certificates/",
    "/projects/",
    "/degrees/",
    "/mastertrack/",
    "/programs/",
];

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraLessonDto {
    pub id: String,
    pub course_id: String,
    pub module_id: String,
    pub order_index: i64,
    pub title: String,
    pub lesson_type: String,
    pub estimated_minutes: Option<i64>,
    pub external_url: Option<String>,
    pub progress_status: String,
    pub completed_at_utc: Option<String>,
    pub actual_study_minutes: Option<i64>,
    pub scheduled_date_local: Option<String>,
    pub scheduled_start_sec: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraModuleDto {
    pub id: String,
    pub course_id: String,
    pub order_index: i64,
    pub title: String,
    pub lessons: Vec<CourseraLessonDto>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraStudySessionDto {
    pub id: String,
    pub course_id: String,
    pub plan_block_id: Option<String>,
    pub session_number: i64,
    pub lesson_ids: Vec<String>,
    pub lesson_titles: Vec<String>,
    pub scheduled_start_sec: i64,
    pub scheduled_end_sec: i64,
    pub scheduled_date_local: String,
    pub duration_minutes: i64,
    pub actual_elapsed_seconds: i64,
    pub status: String,
    pub is_overdue: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraCourseAggregateDto {
    pub id: String,
    pub platform: String,
    pub canonical_url: String,
    pub entry_url: Option<String>,
    pub normalized_course_key: String,
    pub title: String,
    pub instructor: Option<String>,
    pub description: Option<String>,
    pub estimated_total_minutes: Option<i64>,
    pub status: String,
    pub daily_minutes: i64,
    pub preferred_time_local: String,
    pub selected_weekdays: Vec<u8>,
    pub start_date_local: String,
    pub deadline_date_local: Option<String>,
    pub modules: Vec<CourseraModuleDto>,
    pub sessions: Vec<CourseraStudySessionDto>,
    pub completed_lessons_count: usize,
    pub skipped_lessons_count: usize,
    pub in_progress_lessons_count: usize,
    pub total_lessons_count: usize,
    pub progress_percent: u8,
    pub progress_basis: String,
    pub remaining_estimated_minutes: i64,
    pub actual_study_minutes_total: i64,
    pub tracked_study_minutes_total: i64,
    pub next_lesson_id: Option<String>,
    pub next_lesson_title: Option<String>,
    pub next_scheduled_date_local: Option<String>,
    pub next_scheduled_start_sec: Option<i64>,
    pub overdue_sessions_count: usize,
    pub created_at_utc: String,
    pub updated_at_utc: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitialCourseraLessonInput {
    pub title: String,
    pub lesson_type: String,
    pub estimated_minutes: Option<i64>,
    pub external_url: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitialCourseraModuleInput {
    pub title: String,
    pub lessons: Vec<InitialCourseraLessonInput>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCourseraCourseInput {
    pub url: String,
    pub title: String,
    pub instructor: Option<String>,
    pub description: Option<String>,
    pub estimated_total_minutes: Option<i64>,
    pub daily_minutes: Option<i64>,
    pub preferred_time_local: Option<String>,
    pub selected_weekdays: Option<Vec<u8>>,
    pub start_date_local: Option<String>,
    pub deadline_date_local: Option<String>,
    pub initial_modules: Option<Vec<InitialCourseraModuleInput>>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCourseraCurriculumInput {
    pub course_id: String,
    pub modules: Vec<InitialCourseraModuleInput>,
    pub replace_existing: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCourseraCourseInput {
    pub course_id: String,
    pub title: Option<String>,
    pub instructor: Option<Option<String>>,
    pub description: Option<Option<String>>,
    pub estimated_total_minutes: Option<Option<i64>>,
    pub status: Option<String>,
    pub daily_minutes: Option<i64>,
    pub preferred_time_local: Option<String>,
    pub selected_weekdays: Option<Vec<u8>>,
    pub start_date_local: Option<String>,
    pub deadline_date_local: Option<Option<String>>,
    pub entry_url: Option<Option<String>>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertCourseraModuleInput {
    pub course_id: String,
    pub module_id: Option<String>,
    pub title: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderCourseraModulesInput {
    pub course_id: String,
    pub ordered_module_ids: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertCourseraLessonInput {
    pub course_id: String,
    pub module_id: String,
    pub lesson_id: Option<String>,
    pub title: String,
    pub lesson_type: String,
    pub estimated_minutes: Option<i64>,
    pub external_url: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderCourseraLessonsInput {
    pub course_id: String,
    pub module_id: String,
    pub ordered_lesson_ids: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCourseraLessonProgressInput {
    pub course_id: String,
    pub lesson_id: String,
    pub progress_status: String,
    pub actual_study_minutes: Option<i64>,
    pub confirm_completion: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCourseraScheduleBlockInput {
    pub session_number: i64,
    pub lesson_ids: Vec<String>,
    pub lesson_titles: Vec<String>,
    pub start_sec: i64,
    pub end_sec: i64,
    pub scheduled_date_local: String,
    pub duration_minutes: i64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmCourseraScheduleInput {
    pub course_id: String,
    pub daily_minutes: i64,
    pub preferred_time_local: String,
    pub selected_weekdays: Vec<u8>,
    pub start_date_local: String,
    pub deadline_date_local: Option<String>,
    pub sessions: Vec<SaveCourseraScheduleBlockInput>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RescheduleCourseraSessionInput {
    pub course_id: String,
    pub session_id: String,
    pub new_start_sec: i64,
    pub new_end_sec: i64,
    pub new_scheduled_date_local: String,
}

fn is_coursera_host(host: &str) -> bool {
    let lower = host.to_ascii_lowercase();
    if lower.contains("xn--") {
        return false;
    }
    if lower == "coursera.org" || lower == "www.coursera.org" {
        return true;
    }
    if let Some(sub) = lower.strip_suffix(".coursera.org") {
        return !sub.is_empty()
            && sub
                .split('.')
                .all(|label| !label.is_empty() && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
    }
    false
}

pub fn validate_and_normalize_coursera_url(
    raw: &str,
    require_course_path: bool,
) -> Result<(String, String), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter a Coursera HTTPS URL.".into());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control() || c == '<' || c == '>') {
        return Err("URL must not contain spaces or invalid characters.".into());
    }

    let rest = if let Some(after) = trimmed.strip_prefix("https://") {
        after
    } else if let Some((scheme, _)) = trimmed.split_once("://") {
        if scheme.eq_ignore_ascii_case("https") {
            &trimmed[8..]
        } else {
            return Err("Only HTTPS Coursera links are permitted.".into());
        }
    } else {
        return Err("Enter a valid HTTPS URL such as https://www.coursera.org/learn/course-name.".into());
    };

    let without_fragment = rest.split('#').next().unwrap_or(rest);
    let auth_end = without_fragment
        .find(|c| c == '/' || c == '?')
        .unwrap_or(without_fragment.len());
    let authority = &without_fragment[..auth_end];
    let tail = &without_fragment[auth_end..];

    if authority.is_empty() {
        return Err("URL must contain an official coursera.org domain.".into());
    }
    if authority.contains('@') {
        return Err("URL must not contain embedded credentials.".into());
    }
    let (host, port_opt) = if let Some((h, p)) = authority.split_once(':') {
        let port: u16 = p
            .parse()
            .map_err(|_| "Non-standard URL ports are not permitted.".to_string())?;
        (h, Some(port))
    } else {
        (authority, None)
    };
    if matches!(port_opt, Some(p) if p != 443) {
        return Err("Non-standard URL ports are not permitted.".into());
    }
    if !is_coursera_host(host) {
        return Err("Only official coursera.org HTTPS URLs are permitted.".into());
    }

    let (raw_path, raw_query) = match tail.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (tail, None),
    };
    let trimmed_path = raw_path.trim_end_matches('/');
    let norm_path = if trimmed_path.is_empty() { "/" } else { trimmed_path };
    let lower_path = norm_path.to_ascii_lowercase();

    if DISALLOWED_PATHS
        .iter()
        .any(|prefix| lower_path == *prefix || lower_path.starts_with(&format!("{prefix}/")))
    {
        return Err("Account, payment, and login links cannot be added as courses.".into());
    }

    let is_course_path = COURSE_PATH_PREFIXES.iter().any(|p| lower_path.starts_with(p));
    let segments: Vec<&str> = norm_path.split('/').filter(|s| !s.is_empty()).collect();
    if require_course_path && (!is_course_path || segments.len() < 2) {
        return Err("Use a specific Coursera course link such as https://www.coursera.org/learn/course-name.".into());
    }
    // A pasted lecture deep link is still a course import: store the course
    // home URL. Optional lesson URLs keep their full path when require_course_path=false.
    let canonical_path = if require_course_path && is_course_path {
        format!("/{}/{}", segments[0], segments[1])
    } else {
        norm_path.to_string()
    };

    let canonical_host = if host.eq_ignore_ascii_case("coursera.org") {
        "www.coursera.org".to_string()
    } else {
        host.to_ascii_lowercase()
    };

    let kept_query: Vec<&str> = raw_query
        .map(|q| {
            q.split('&')
                .filter(|pair| !pair.is_empty())
                .filter(|pair| {
                    let key = pair.split('=').next().unwrap_or(pair).to_ascii_lowercase();
                    !TRACKING_PARAMS.iter().any(|p| key == *p || key.starts_with(p))
                })
                .collect()
        })
        .unwrap_or_default();

    let canonical_url = if kept_query.is_empty() {
        format!("https://{canonical_host}{canonical_path}")
    } else {
        format!("https://{canonical_host}{canonical_path}?{}", kept_query.join("&"))
    };
    let normalized_key = format!("coursera:{}", canonical_path.to_ascii_lowercase());
    Ok((canonical_url, normalized_key))
}

fn clean_opt_text(v: Option<String>, max_len: usize) -> Option<String> {
    v.map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(max_len).collect())
}

fn validate_weekdays(days: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    for &d in days {
        if d > 6 {
            return Err("Invalid weekday index.".into());
        }
        if !out.contains(&d) {
            out.push(d);
        }
    }
    if out.is_empty() {
        out = vec![1, 2, 3, 4, 5];
    }
    out.sort();
    Ok(out)
}

fn validate_hhmm(time_str: &str) -> Result<String, String> {
    let trimmed = time_str.trim();
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() != 2 {
        return Err("Choose a valid HH:MM study time.".into());
    }
    let hh: u8 = parts[0].parse().map_err(|_| "Choose a valid HH:MM study time.".to_string())?;
    let mm: u8 = parts[1].parse().map_err(|_| "Choose a valid HH:MM study time.".to_string())?;
    if hh > 23 || mm > 59 {
        return Err("Choose a valid HH:MM study time.".into());
    }
    Ok(format!("{hh:02}:{mm:02}"))
}

fn current_epoch_sec() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn assemble_course_aggregate(conn: &Connection, course_id: &str) -> Result<CourseraCourseAggregateDto, String> {
    let row = conn
        .query_row(
            "SELECT id, platform, canonical_url, normalized_course_key, title, instructor, description,
                    estimated_total_minutes, status, daily_minutes, preferred_time_local, selected_weekdays_json,
                    start_date_local, deadline_date_local, created_at_utc, updated_at_utc, entry_url
             FROM external_courses WHERE id = ?1",
            params![course_id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<i64>>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, i64>(9)?,
                    r.get::<_, String>(10)?,
                    r.get::<_, String>(11)?,
                    r.get::<_, String>(12)?,
                    r.get::<_, Option<String>>(13)?,
                    r.get::<_, String>(14)?,
                    r.get::<_, String>(15)?,
                    r.get::<_, Option<String>>(16)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Coursera course not found.".to_string())?;

    let selected_weekdays: Vec<u8> = serde_json::from_str(&row.11).unwrap_or_else(|_| vec![1, 2, 3, 4, 5]);
    let now_sec = current_epoch_sec();

    let mut sess_stmt = conn
        .prepare(
            "SELECT s.id, s.course_id, s.plan_block_id, s.session_number, s.lesson_ids_json, s.lesson_titles_json,
                    s.scheduled_start_sec, s.scheduled_end_sec, s.scheduled_date_local, s.duration_minutes, s.status,
                    COALESCE(pb.completed, 0), COALESCE(pb.actual_elapsed_sec, 0)
             FROM external_course_sessions s
             LEFT JOIN plan_blocks pb ON pb.id = s.plan_block_id
             WHERE s.course_id = ?1
             ORDER BY s.session_number ASC",
        )
        .map_err(|e| e.to_string())?;
    let mut sessions = Vec::new();
    let mut lesson_schedule_map: HashMap<String, (String, i64)> = HashMap::new();
    let sess_rows = sess_stmt
        .query_map(params![course_id], |r| {
            let id: String = r.get(0)?;
            let cid: String = r.get(1)?;
            let plan_block_id: Option<String> = r.get(2)?;
            let session_number: i64 = r.get(3)?;
            let l_ids_json: String = r.get(4)?;
            let l_titles_json: String = r.get(5)?;
            let start_sec: i64 = r.get(6)?;
            let end_sec: i64 = r.get(7)?;
            let date_local: String = r.get(8)?;
            let dur_min: i64 = r.get(9)?;
            let raw_status: String = r.get(10)?;
            let pb_completed: i64 = r.get(11)?;
            let actual_elapsed_seconds: i64 = r.get(12)?;
            let status = if pb_completed > 0 && raw_status == "scheduled" {
                "completed".to_string()
            } else {
                raw_status
            };
            let lesson_ids: Vec<String> = serde_json::from_str(&l_ids_json).unwrap_or_default();
            let lesson_titles: Vec<String> = serde_json::from_str(&l_titles_json).unwrap_or_default();
            let is_overdue = status == "scheduled" && end_sec < now_sec;
            Ok(CourseraStudySessionDto {
                id,
                course_id: cid,
                plan_block_id,
                session_number,
                lesson_ids,
                lesson_titles,
                scheduled_start_sec: start_sec,
                scheduled_end_sec: end_sec,
                scheduled_date_local: date_local,
                duration_minutes: dur_min,
                actual_elapsed_seconds: actual_elapsed_seconds.max(0),
                status,
                is_overdue,
            })
        })
        .map_err(|e| e.to_string())?;
    for s_res in sess_rows {
        let s = s_res.map_err(|e| e.to_string())?;
        if s.status != "skipped" {
            for lid in &s.lesson_ids {
                lesson_schedule_map
                    .entry(lid.clone())
                    .or_insert_with(|| (s.scheduled_date_local.clone(), s.scheduled_start_sec));
            }
        }
        sessions.push(s);
    }

    let mut mod_stmt = conn
        .prepare(
            "SELECT id, course_id, order_index, title
             FROM external_course_modules
             WHERE course_id = ?1
             ORDER BY order_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let mod_rows: Vec<(String, String, i64, String)> = mod_stmt
        .query_map(params![course_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut lesson_stmt = conn
        .prepare(
            "SELECT id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                    external_url, progress_status, completed_at_utc, actual_study_minutes
             FROM external_course_lessons
             WHERE course_id = ?1
             ORDER BY order_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let all_lessons: Vec<CourseraLessonDto> = lesson_stmt
        .query_map(params![course_id], |r| {
            let id: String = r.get(0)?;
            let sched = lesson_schedule_map.get(&id);
            Ok(CourseraLessonDto {
                id: id.clone(),
                course_id: r.get(1)?,
                module_id: r.get(2)?,
                order_index: r.get(3)?,
                title: r.get(4)?,
                lesson_type: r.get(5)?,
                estimated_minutes: r.get(6)?,
                external_url: r.get(7)?,
                progress_status: r.get(8)?,
                completed_at_utc: r.get(9)?,
                actual_study_minutes: r.get(10)?,
                scheduled_date_local: sched.map(|v| v.0.clone()),
                scheduled_start_sec: sched.map(|v| v.1),
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut modules = Vec::with_capacity(mod_rows.len());
    for (m_id, c_id, ord, m_title) in mod_rows {
        let lessons: Vec<CourseraLessonDto> = all_lessons
            .iter()
            .filter(|l| l.module_id == m_id)
            .cloned()
            .collect();
        modules.push(CourseraModuleDto {
            id: m_id,
            course_id: c_id,
            order_index: ord,
            title: m_title,
            lessons,
        });
    }

    let ordered_lessons: Vec<&CourseraLessonDto> = modules.iter().flat_map(|m| m.lessons.iter()).collect();
    let total_lessons_count = ordered_lessons.len();
    let mut completed_lessons_count = 0usize;
    let mut skipped_lessons_count = 0usize;
    let mut in_progress_lessons_count = 0usize;
    let mut remaining_lessons_count = 0usize;
    let mut all_have_duration = total_lessons_count > 0;
    let mut total_dur = 0i64;
    let mut completed_dur = 0i64;
    let mut remaining_dur = 0i64;
    let mut actual_study_total = 0i64;
    let mut next_lesson: Option<&CourseraLessonDto> = None;

    for l in &ordered_lessons {
        if let Some(m) = l.actual_study_minutes {
            actual_study_total += m.max(0);
        }
        match l.estimated_minutes {
            Some(est) if est > 0 => total_dur += est,
            _ => all_have_duration = false,
        }
        match l.progress_status.as_str() {
            "completed" => {
                completed_lessons_count += 1;
                if let Some(est) = l.estimated_minutes.filter(|v| *v > 0) {
                    completed_dur += est;
                }
            }
            "skipped" => {
                skipped_lessons_count += 1;
            }
            "in_progress" => {
                in_progress_lessons_count += 1;
                remaining_lessons_count += 1;
                if next_lesson.is_none() {
                    next_lesson = Some(*l);
                }
                if let Some(est) = l.estimated_minutes.filter(|v| *v > 0) {
                    remaining_dur += est;
                }
            }
            _ => {
                remaining_lessons_count += 1;
                if next_lesson.is_none() {
                    next_lesson = Some(*l);
                }
                if let Some(est) = l.estimated_minutes.filter(|v| *v > 0) {
                    remaining_dur += est;
                }
            }
        }
    }

    let (progress_percent, progress_basis) = if total_lessons_count == 0 {
        (0u8, "lesson_count".to_string())
    } else if all_have_duration && total_dur > 0 {
        let pct = ((completed_dur as f64 / total_dur as f64) * 100.0).round().clamp(0.0, 100.0) as u8;
        (pct, "duration_weighted".to_string())
    } else {
        let pct = ((completed_lessons_count as f64 / total_lessons_count as f64) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u8;
        (pct, "lesson_count".to_string())
    };

    let remaining_estimated_minutes = if all_have_duration {
        remaining_dur
    } else if remaining_lessons_count > 0 {
        if let Some(est_total) = row.7.filter(|v| *v > 0) {
            let prorated = ((est_total as f64) * (remaining_lessons_count as f64 / total_lessons_count.max(1) as f64)).round() as i64;
            remaining_dur.max(prorated)
        } else if remaining_dur > 0 {
            remaining_dur
        } else {
            (remaining_lessons_count as i64) * 30
        }
    } else if total_lessons_count == 0 {
        row.7.unwrap_or(0).max(0)
    } else {
        0
    };

    let next_sched_session = sessions.iter().find(|s| s.status == "scheduled");
    let overdue_sessions_count = sessions.iter().filter(|s| s.is_overdue).count();
    let tracked_study_minutes_total = sessions.iter()
        .map(|session| session.actual_elapsed_seconds.max(0))
        .sum::<i64>() / 60;
    let next_lesson_id = next_lesson.map(|l| l.id.clone());
    let next_lesson_title = next_lesson.map(|l| l.title.clone());
    let next_scheduled_date_local = next_sched_session.map(|s| s.scheduled_date_local.clone());
    let next_scheduled_start_sec = next_sched_session.map(|s| s.scheduled_start_sec);

    Ok(CourseraCourseAggregateDto {
        id: row.0,
        platform: row.1,
        canonical_url: row.2,
        entry_url: row.16,
        normalized_course_key: row.3,
        title: row.4,
        instructor: row.5,
        description: row.6,
        estimated_total_minutes: row.7,
        status: row.8,
        daily_minutes: row.9,
        preferred_time_local: row.10,
        selected_weekdays,
        start_date_local: row.12,
        deadline_date_local: row.13,
        modules,
        sessions,
        completed_lessons_count,
        skipped_lessons_count,
        in_progress_lessons_count,
        total_lessons_count,
        progress_percent,
        progress_basis,
        remaining_estimated_minutes,
        actual_study_minutes_total: actual_study_total,
        tracked_study_minutes_total,
        next_lesson_id,
        next_lesson_title,
        next_scheduled_date_local,
        next_scheduled_start_sec,
        overdue_sessions_count,
        created_at_utc: row.14,
        updated_at_utc: row.15,
    })
}

pub fn list_coursera_courses(store: &LearningStore) -> Result<Vec<CourseraCourseAggregateDto>, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn = store.open_conn()?;
    let mut stmt = conn
        .prepare("SELECT id FROM external_courses WHERE platform = 'coursera' ORDER BY updated_at_utc DESC")
        .map_err(|e| e.to_string())?;
    let ids: Vec<String> = stmt
        .query_map([], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        out.push(assemble_course_aggregate(&conn, &id)?);
    }
    Ok(out)
}

pub fn get_coursera_course(store: &LearningStore, course_id: &str) -> Result<CourseraCourseAggregateDto, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn = store.open_conn()?;
    assemble_course_aggregate(&conn, course_id)
}

pub fn create_coursera_course(
    store: &LearningStore,
    input: CreateCourseraCourseInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let (canonical_url, normalized_key) = validate_and_normalize_coursera_url(&input.url, true)?;
    let (normalized_entry_url, _) = validate_and_normalize_coursera_url(&input.url, false)?;
    let entry_url = if normalized_entry_url != canonical_url {
        Some(normalized_entry_url)
    } else {
        None
    };
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 200 {
        return Err("Enter a course title between 1 and 200 characters.".into());
    }
    let instructor = clean_opt_text(input.instructor, 120);
    let description = clean_opt_text(input.description, 2000);
    let estimated_total_minutes = input.estimated_total_minutes.filter(|m| *m > 0).map(|m| m.min(200_000));
    let daily_minutes = input.daily_minutes.unwrap_or(45).clamp(15, 360);
    let preferred_time_local = validate_hhmm(input.preferred_time_local.as_deref().unwrap_or("19:00"))?;
    let weekdays = validate_weekdays(&input.selected_weekdays.unwrap_or_else(|| vec![1, 2, 3, 4, 5]))?;
    let weekdays_json = serde_json::to_string(&weekdays).map_err(|e| e.to_string())?;
    let start_date_local = input
        .start_date_local
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() == 10)
        .unwrap_or_else(|| now_utc_iso()[..10].to_string());
    let deadline_date_local = input
        .deadline_date_local
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() == 10);

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;

    if let Some(existing_title) = conn
        .query_row(
            "SELECT title FROM external_courses WHERE normalized_course_key = ?1 LIMIT 1",
            params![&normalized_key],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
    {
        return Err(format!("This Coursera course is already in ME.: {existing_title}"));
    }

    let now = now_utc_iso();
    let course_id = new_entity_id("extcrs");
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO external_courses (
            id, platform, canonical_url, normalized_course_key, title, instructor, description,
            estimated_total_minutes, status, daily_minutes, preferred_time_local, selected_weekdays_json,
            start_date_local, deadline_date_local, created_at_utc, updated_at_utc, entry_url
        ) VALUES (?1, 'coursera', ?2, ?3, ?4, ?5, ?6, ?7, 'active', ?8, ?9, ?10, ?11, ?12, ?13, ?13, ?14)",
        params![
            &course_id,
            &canonical_url,
            &normalized_key,
            &title,
            &instructor,
            &description,
            &estimated_total_minutes,
            &daily_minutes,
            &preferred_time_local,
            &weekdays_json,
            &start_date_local,
            &deadline_date_local,
            &now,
            &entry_url,
        ],
    )
    .map_err(|e| e.to_string())?;

    if let Some(mods) = input.initial_modules {
        for (m_idx, m_in) in mods.into_iter().enumerate() {
            let m_title = m_in.title.trim().to_string();
            if m_title.is_empty() {
                continue;
            }
            let module_id = new_entity_id("extmod");
            tx.execute(
                "INSERT INTO external_course_modules (id, course_id, order_index, title, created_at_utc, updated_at_utc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                params![&module_id, &course_id, m_idx as i64, &m_title, &now],
            )
            .map_err(|e| e.to_string())?;

            for (l_idx, l_in) in m_in.lessons.into_iter().enumerate() {
                let l_title = l_in.title.trim().to_string();
                if l_title.is_empty() {
                    continue;
                }
                let lesson_type = l_in.lesson_type.trim().to_ascii_lowercase();
                if !VALID_LESSON_TYPES.contains(&lesson_type.as_str()) {
                    return Err("Unsupported Coursera lesson type.".into());
                }
                let lesson_url = match l_in.external_url {
                    Some(ref raw_l) if !raw_l.trim().is_empty() => {
                        Some(validate_and_normalize_coursera_url(raw_l, false)?.0)
                    }
                    _ => None,
                };
                let est = l_in.estimated_minutes.filter(|v| *v > 0).map(|v| v.min(10_000));
                let lesson_id = new_entity_id("extles");
                tx.execute(
                    "INSERT INTO external_course_lessons (
                        id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                        external_url, progress_status, completed_at_utc, actual_study_minutes, created_at_utc, updated_at_utc
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'not_started', NULL, NULL, ?9, ?9)",
                    params![&lesson_id, &course_id, &module_id, l_idx as i64, &l_title, &lesson_type, &est, &lesson_url, &now],
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &course_id)
}

pub fn import_coursera_curriculum(
    store: &LearningStore,
    input: ImportCourseraCurriculumInput,
) -> Result<CourseraCourseAggregateDto, String> {
    if input.modules.is_empty() || input.modules.len() > 250 {
        return Err("Import between 1 and 250 Coursera modules.".into());
    }

    let mut lesson_total = 0usize;
    for module in &input.modules {
        let module_title = module.title.trim();
        if module_title.is_empty() || module_title.chars().count() > 200 {
            return Err("Every imported module needs a title of 1–200 characters.".into());
        }
        lesson_total += module.lessons.len();
        if lesson_total > 5_000 {
            return Err("A Coursera curriculum can contain at most 5,000 lessons.".into());
        }
        for lesson in &module.lessons {
            let title = lesson.title.trim();
            if title.is_empty() || title.chars().count() > 200 {
                return Err("Every imported lesson needs a title of 1–200 characters.".into());
            }
            let kind = lesson.lesson_type.trim().to_ascii_lowercase();
            if !VALID_LESSON_TYPES.contains(&kind.as_str()) {
                return Err("Unsupported Coursera lesson type.".into());
            }
            if let Some(raw_url) = lesson.external_url.as_deref().filter(|url| !url.trim().is_empty()) {
                validate_and_normalize_coursera_url(raw_url, false)?;
            }
            if let Some(minutes) = lesson.estimated_minutes {
                if minutes < 1 || minutes > 10_000 {
                    return Err("Lesson duration must be between 1 and 10,000 minutes.".into());
                }
            }
        }
    }

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let course_exists: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM external_courses WHERE id = ?1",
            params![&input.course_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if course_exists == 0 {
        return Err("Coursera course not found.".into());
    }

    let base_order: i64 = if input.replace_existing {
        let progress_count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM external_course_lessons
                 WHERE course_id = ?1
                   AND (progress_status <> 'not_started' OR actual_study_minutes IS NOT NULL OR completed_at_utc IS NOT NULL)",
                params![&input.course_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        let session_count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM external_course_sessions WHERE course_id = ?1",
                params![&input.course_id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if progress_count > 0 || session_count > 0 {
            return Err("This course already has learning history or scheduled sessions. Import the new outline as additional modules to preserve that history.".into());
        }
        tx.execute(
            "DELETE FROM external_course_modules WHERE course_id = ?1",
            params![&input.course_id],
        )
        .map_err(|e| e.to_string())?;
        0
    } else {
        tx.query_row(
            "SELECT COALESCE(MAX(order_index) + 1, 0)
             FROM external_course_modules WHERE course_id = ?1",
            params![&input.course_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?
    };

    if base_order + input.modules.len() as i64 > 250 {
        return Err("This course can contain at most 250 modules.".into());
    }

    let now = now_utc_iso();
    for (module_index, module) in input.modules.into_iter().enumerate() {
        let module_id = new_entity_id("extmod");
        let module_title = module.title.trim().to_string();
        tx.execute(
            "INSERT INTO external_course_modules
             (id, course_id, order_index, title, created_at_utc, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![&module_id, &input.course_id, base_order + module_index as i64, &module_title, &now],
        )
        .map_err(|e| e.to_string())?;

        for (lesson_index, lesson) in module.lessons.into_iter().enumerate() {
            let lesson_id = new_entity_id("extles");
            let lesson_title = lesson.title.trim().to_string();
            let lesson_type = lesson.lesson_type.trim().to_ascii_lowercase();
            let external_url = match lesson.external_url {
                Some(raw_url) if !raw_url.trim().is_empty() => {
                    Some(validate_and_normalize_coursera_url(&raw_url, false)?.0)
                }
                _ => None,
            };
            let estimated_minutes = lesson.estimated_minutes.filter(|minutes| *minutes > 0);
            tx.execute(
                "INSERT INTO external_course_lessons (
                    id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                    external_url, progress_status, completed_at_utc, actual_study_minutes,
                    created_at_utc, updated_at_utc
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'not_started', NULL, NULL, ?9, ?9)",
                params![
                    &lesson_id,
                    &input.course_id,
                    &module_id,
                    lesson_index as i64,
                    &lesson_title,
                    &lesson_type,
                    &estimated_minutes,
                    &external_url,
                    &now,
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.execute(
        "UPDATE external_courses SET updated_at_utc = ?1 WHERE id = ?2",
        params![&now, &input.course_id],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn update_coursera_course(
    store: &LearningStore,
    input: UpdateCourseraCourseInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn = store.open_conn()?;
    let now = now_utc_iso();

    if let Some(title) = input.title {
        let trimmed = title.trim().to_string();
        if trimmed.is_empty() || trimmed.chars().count() > 200 {
            return Err("Enter a course title between 1 and 200 characters.".into());
        }
        conn.execute(
            "UPDATE external_courses SET title = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![&trimmed, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(inst) = input.instructor {
        conn.execute(
            "UPDATE external_courses SET instructor = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![clean_opt_text(inst, 120), &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(desc) = input.description {
        conn.execute(
            "UPDATE external_courses SET description = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![clean_opt_text(desc, 2000), &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(entry_url) = input.entry_url {
        let normalized = match entry_url {
            Some(raw) if !raw.trim().is_empty() => {
                Some(validate_and_normalize_coursera_url(&raw, false)?.0)
            }
            _ => None,
        };
        conn.execute(
            "UPDATE external_courses SET entry_url = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![normalized, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(est) = input.estimated_total_minutes {
        let valid_est = est.filter(|v| *v > 0).map(|v| v.min(200_000));
        conn.execute(
            "UPDATE external_courses SET estimated_total_minutes = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![valid_est, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(status) = input.status {
        let norm = status.trim().to_ascii_lowercase();
        if !VALID_COURSE_STATES.contains(&norm.as_str()) {
            return Err("Invalid course status.".into());
        }
        conn.execute(
            "UPDATE external_courses SET status = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![&norm, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(dm) = input.daily_minutes {
        conn.execute(
            "UPDATE external_courses SET daily_minutes = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![dm.clamp(15, 360), &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(pt) = input.preferred_time_local {
        let valid = validate_hhmm(&pt)?;
        conn.execute(
            "UPDATE external_courses SET preferred_time_local = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![&valid, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(wds) = input.selected_weekdays {
        let valid_wds = validate_weekdays(&wds)?;
        let json = serde_json::to_string(&valid_wds).map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE external_courses SET selected_weekdays_json = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![&json, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(sd) = input.start_date_local {
        let trimmed = sd.trim().to_string();
        if trimmed.len() == 10 {
            conn.execute(
                "UPDATE external_courses SET start_date_local = ?1, updated_at_utc = ?2 WHERE id = ?3",
                params![&trimmed, &now, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(dl) = input.deadline_date_local {
        let clean = dl.map(|s| s.trim().to_string()).filter(|s| s.len() == 10);
        conn.execute(
            "UPDATE external_courses SET deadline_date_local = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![&clean, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }

    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn delete_coursera_course(
    store: &LearningStore,
    course_id: &str,
    confirmed: bool,
) -> Result<(), String> {
    if !confirmed {
        return Err("Deleting a course requires explicit confirmation.".into());
    }
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let series_key = format!("coursera:{course_id}");
    tx.execute(
        "DELETE FROM plan_blocks WHERE series_id = ?1 AND completed = 0",
        params![&series_key],
    )
    .map_err(|e| e.to_string())?;
    let rows = tx
        .execute("DELETE FROM external_courses WHERE id = ?1", params![course_id])
        .map_err(|e| e.to_string())?;
    if rows == 0 {
        return Err("Coursera course not found.".into());
    }
    tx.commit().map_err(|e| e.to_string())
}

pub fn upsert_coursera_module(
    store: &LearningStore,
    input: UpsertCourseraModuleInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 200 {
        return Err("Enter a module title between 1 and 200 characters.".into());
    }
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(mod_id) = input.module_id {
        let updated = tx
            .execute(
                "UPDATE external_course_modules SET title = ?1, updated_at_utc = ?2 WHERE id = ?3 AND course_id = ?4",
                params![&title, &now, &mod_id, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        if updated == 0 {
            return Err("Module not found.".into());
        }
    } else {
        let next_idx: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(order_index) + 1, 0) FROM external_course_modules WHERE course_id = ?1",
                params![&input.course_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let new_id = new_entity_id("extmod");
        tx.execute(
            "INSERT INTO external_course_modules (id, course_id, order_index, title, created_at_utc, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![&new_id, &input.course_id, next_idx, &title, &now],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "UPDATE external_courses SET updated_at_utc = ?1 WHERE id = ?2",
        params![&now, &input.course_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn delete_coursera_module(
    store: &LearningStore,
    course_id: &str,
    module_id: &str,
) -> Result<CourseraCourseAggregateDto, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let deleted = tx
        .execute(
            "DELETE FROM external_course_modules WHERE id = ?1 AND course_id = ?2",
            params![module_id, course_id],
        )
        .map_err(|e| e.to_string())?;
    if deleted == 0 {
        return Err("Module not found.".into());
    }
    let remaining_ids: Vec<String> = {
        let mut s = tx
            .prepare("SELECT id FROM external_course_modules WHERE course_id = ?1 ORDER BY order_index ASC")
            .map_err(|e| e.to_string())?;
        let rows = s
            .query_map(params![course_id], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    for (idx, mid) in remaining_ids.into_iter().enumerate() {
        tx.execute(
            "UPDATE external_course_modules SET order_index = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![idx as i64, &now, &mid],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "UPDATE external_courses SET updated_at_utc = ?1 WHERE id = ?2",
        params![&now, course_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, course_id)
}

pub fn reorder_coursera_modules(
    store: &LearningStore,
    input: ReorderCourseraModulesInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let existing_count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM external_course_modules WHERE course_id = ?1",
            params![&input.course_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if existing_count as usize != input.ordered_module_ids.len() {
        return Err("Module order list does not match the current modules.".into());
    }
    for (idx, mid) in input.ordered_module_ids.iter().enumerate() {
        let updated = tx
            .execute(
                "UPDATE external_course_modules SET order_index = ?1, updated_at_utc = ?2 WHERE id = ?3 AND course_id = ?4",
                params![idx as i64, &now, mid, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        if updated == 0 {
            return Err("Invalid module in reorder request.".into());
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn upsert_coursera_lesson(
    store: &LearningStore,
    input: UpsertCourseraLessonInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 220 {
        return Err("Enter a lesson title between 1 and 220 characters.".into());
    }
    let lesson_type = input.lesson_type.trim().to_ascii_lowercase();
    if !VALID_LESSON_TYPES.contains(&lesson_type.as_str()) {
        return Err("Choose a valid lesson type.".into());
    }
    let estimated_minutes = input.estimated_minutes.filter(|v| *v > 0).map(|v| v.min(10_000));
    let external_url = match input.external_url {
        Some(ref raw) if !raw.trim().is_empty() => Some(validate_and_normalize_coursera_url(raw, false)?.0),
        _ => None,
    };

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(lid) = input.lesson_id {
        let updated = tx
            .execute(
                "UPDATE external_course_lessons
                 SET title = ?1, lesson_type = ?2, estimated_minutes = ?3, external_url = ?4, updated_at_utc = ?5
                 WHERE id = ?6 AND course_id = ?7",
                params![&title, &lesson_type, &estimated_minutes, &external_url, &now, &lid, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        if updated == 0 {
            return Err("Lesson not found.".into());
        }
    } else {
        let next_idx: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(order_index) + 1, 0) FROM external_course_lessons WHERE module_id = ?1",
                params![&input.module_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let new_id = new_entity_id("extles");
        tx.execute(
            "INSERT INTO external_course_lessons (
                id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                external_url, progress_status, completed_at_utc, actual_study_minutes, created_at_utc, updated_at_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'not_started', NULL, NULL, ?9, ?9)",
            params![&new_id, &input.course_id, &input.module_id, next_idx, &title, &lesson_type, &estimated_minutes, &external_url, &now],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "UPDATE external_courses SET updated_at_utc = ?1 WHERE id = ?2",
        params![&now, &input.course_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn delete_coursera_lesson(
    store: &LearningStore,
    course_id: &str,
    lesson_id: &str,
) -> Result<CourseraCourseAggregateDto, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let module_id: Option<String> = tx
        .query_row(
            "SELECT module_id FROM external_course_lessons WHERE id = ?1 AND course_id = ?2",
            params![lesson_id, course_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(mid) = module_id else {
        return Err("Lesson not found.".into());
    };
    tx.execute(
        "DELETE FROM external_course_lessons WHERE id = ?1 AND course_id = ?2",
        params![lesson_id, course_id],
    )
    .map_err(|e| e.to_string())?;
    let remaining: Vec<String> = {
        let mut s = tx
            .prepare("SELECT id FROM external_course_lessons WHERE module_id = ?1 ORDER BY order_index ASC")
            .map_err(|e| e.to_string())?;
        let rows = s
            .query_map(params![&mid], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    for (idx, lid) in remaining.into_iter().enumerate() {
        tx.execute(
            "UPDATE external_course_lessons SET order_index = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![idx as i64, &now, &lid],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, course_id)
}

pub fn reorder_coursera_lessons(
    store: &LearningStore,
    input: ReorderCourseraLessonsInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let existing_count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM external_course_lessons WHERE module_id = ?1 AND course_id = ?2",
            params![&input.module_id, &input.course_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if existing_count as usize != input.ordered_lesson_ids.len() {
        return Err("Lesson order list does not match current lessons in this module.".into());
    }
    for (idx, lid) in input.ordered_lesson_ids.iter().enumerate() {
        let updated = tx
            .execute(
                "UPDATE external_course_lessons SET order_index = ?1, updated_at_utc = ?2 WHERE id = ?3 AND module_id = ?4 AND course_id = ?5",
                params![idx as i64, &now, lid, &input.module_id, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        if updated == 0 {
            return Err("Invalid lesson in reorder request.".into());
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn update_coursera_lesson_progress(
    store: &LearningStore,
    input: UpdateCourseraLessonProgressInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let status = input.progress_status.trim().to_ascii_lowercase();
    if !VALID_PROGRESS_STATES.contains(&status.as_str()) {
        return Err("Invalid lesson progress state.".into());
    }
    if status == "completed" && !input.confirm_completion {
        return Err("Marking a Coursera lesson complete requires user confirmation.".into());
    }

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let completed_at = if status == "completed" { Some(now.clone()) } else { None };
    let actual_minutes = input.actual_study_minutes.map(|m| m.clamp(0, 10_000));

    let updated = if actual_minutes.is_some() {
        tx.execute(
            "UPDATE external_course_lessons
             SET progress_status = ?1, completed_at_utc = ?2, actual_study_minutes = ?3, updated_at_utc = ?4
             WHERE id = ?5 AND course_id = ?6",
            params![&status, &completed_at, &actual_minutes, &now, &input.lesson_id, &input.course_id],
        )
    } else {
        tx.execute(
            "UPDATE external_course_lessons
             SET progress_status = ?1, completed_at_utc = ?2, updated_at_utc = ?3
             WHERE id = ?4 AND course_id = ?5",
            params![&status, &completed_at, &now, &input.lesson_id, &input.course_id],
        )
    }
    .map_err(|e| e.to_string())?;

    if updated == 0 {
        return Err("Lesson not found.".into());
    }

    // Resolve scheduled blocks after a lesson is completed or skipped. A long
    // Coursera item may appear in several time-boxed sessions with the same
    // lesson ID: sessions already started become completed, while unused
    // future parts are skipped and removed from ME. Plan.
    let now_sec = current_epoch_sec();
    let incomplete_sessions: Vec<(String, Option<String>, String, i64, i64)> = {
        let mut s = tx
            .prepare(
                "SELECT s.id, s.plan_block_id, s.lesson_ids_json, s.scheduled_start_sec,
                        COALESCE(pb.completed, 0)
                 FROM external_course_sessions s
                 LEFT JOIN plan_blocks pb ON pb.id = s.plan_block_id
                 WHERE s.course_id = ?1 AND s.status = 'scheduled'",
            )
            .map_err(|e| e.to_string())?;
        let rows = s
            .query_map(params![&input.course_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };

    let mut session_counts_by_lesson: HashMap<String, usize> = HashMap::new();
    for (_, _, lids_json, _, _) in &incomplete_sessions {
        let lesson_ids: Vec<String> = serde_json::from_str(lids_json).unwrap_or_default();
        for lesson_id in lesson_ids {
            *session_counts_by_lesson.entry(lesson_id).or_insert(0) += 1;
        }
    }

    for (sess_id, pb_id, lids_json, scheduled_start_sec, plan_block_completed) in incomplete_sessions {
        let lids: Vec<String> = serde_json::from_str(&lids_json).unwrap_or_default();
        if lids.is_empty() {
            continue;
        }
        let is_split_part = lids.iter().any(|lesson_id| {
            session_counts_by_lesson.get(lesson_id).copied().unwrap_or(0) > 1
        });
        let mut remaining_in_session = 0i64;
        for lid in &lids {
            let st: Option<String> = tx
                .query_row(
                    "SELECT progress_status FROM external_course_lessons WHERE id = ?1",
                    params![lid],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if matches!(st.as_deref(), Some("not_started") | Some("in_progress")) {
                remaining_in_session += 1;
            }
        }

        if remaining_in_session == 0 {
            if !is_split_part || scheduled_start_sec <= now_sec || plan_block_completed > 0 {
                tx.execute(
                    "UPDATE external_course_sessions SET status = 'completed', updated_at_utc = ?1 WHERE id = ?2",
                    params![&now, &sess_id],
                )
                .map_err(|e| e.to_string())?;
                if let Some(pid) = pb_id {
                    tx.execute("UPDATE plan_blocks SET completed = 1 WHERE id = ?1", params![&pid])
                        .map_err(|e| e.to_string())?;
                }
            } else {
                tx.execute(
                    "UPDATE external_course_sessions SET status = 'skipped', updated_at_utc = ?1 WHERE id = ?2",
                    params![&now, &sess_id],
                )
                .map_err(|e| e.to_string())?;
                if let Some(pid) = pb_id {
                    tx.execute("DELETE FROM plan_blocks WHERE id = ?1 AND completed = 0", params![&pid])
                        .map_err(|e| e.to_string())?;
                }
            }
        }
    }

    // Note: Intentionally NEVER emits rows into progression_outbox for self-reported external completions.
    tx.execute(
        "UPDATE external_courses SET updated_at_utc = ?1 WHERE id = ?2",
        params![&now, &input.course_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn confirm_coursera_schedule(
    store: &LearningStore,
    input: ConfirmCourseraScheduleInput,
) -> Result<CourseraCourseAggregateDto, String> {
    if input.sessions.len() > 366 {
        return Err("Cannot schedule more than 366 sessions at once.".into());
    }
    let daily_minutes = input.daily_minutes.clamp(15, 360);
    let preferred_time_local = validate_hhmm(&input.preferred_time_local)?;
    let weekdays = validate_weekdays(&input.selected_weekdays)?;
    let weekdays_json = serde_json::to_string(&weekdays).map_err(|e| e.to_string())?;
    let start_date_local = input.start_date_local.trim().to_string();
    let deadline_date_local = input
        .deadline_date_local
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() == 10);

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let course_title: String = conn
        .query_row(
            "SELECT title FROM external_courses WHERE id = ?1",
            params![&input.course_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Coursera course not found.".to_string())?;

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Preserve completed sessions & completed plan_blocks; remove only uncompleted future scheduled sessions.
    let stale_pb_ids: Vec<String> = {
        let mut stmt = tx
            .prepare(
                "SELECT s.plan_block_id FROM external_course_sessions s
                 LEFT JOIN plan_blocks pb ON pb.id = s.plan_block_id
                 WHERE s.course_id = ?1 AND s.status != 'completed' AND COALESCE(pb.completed, 0) = 0 AND s.plan_block_id IS NOT NULL",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![&input.course_id], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };

    tx.execute(
        "DELETE FROM external_course_sessions WHERE course_id = ?1 AND status != 'completed'",
        params![&input.course_id],
    )
    .map_err(|e| e.to_string())?;

    for pb_id in stale_pb_ids {
        tx.execute(
            "DELETE FROM plan_blocks WHERE id = ?1 AND completed = 0",
            params![&pb_id],
        )
        .map_err(|e| e.to_string())?;
    }

    let max_existing_num: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(session_number), 0) FROM external_course_sessions WHERE course_id = ?1",
            params![&input.course_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let series_id = format!("coursera:{}", input.course_id);
    for (idx, sess) in input.sessions.iter().enumerate() {
        if sess.end_sec <= sess.start_sec || sess.start_sec < 0 || sess.end_sec - sess.start_sec > 86_400 {
            return Err("Invalid session time window.".into());
        }
        let block_id = new_entity_id("extplan");
        if let Some(conflict_title) = personal_conflict(&tx, sess.start_sec, sess.end_sec, &block_id)? {
            return Err(format!(
                "Proposed session {} overlaps existing Plan item \"{conflict_title}\".",
                sess.session_number
            ));
        }
        if let Some(study_title) = study_conflict(&tx, sess.start_sec, sess.end_sec)? {
            return Err(format!(
                "Proposed session {} overlaps scheduled learning \"{study_title}\".",
                sess.session_number
            ));
        }
        // Check intra-batch overlap too
        for prev in &input.sessions[..idx] {
            if sess.start_sec < prev.end_sec && prev.start_sec < sess.end_sec {
                return Err(format!(
                    "Proposed session {} overlaps session {}.",
                    sess.session_number, prev.session_number
                ));
            }
        }

        let summary_label = sess
            .lesson_titles
            .first()
            .map(|t| {
                if sess.lesson_titles.len() > 1 {
                    format!("{t} (+{} more)", sess.lesson_titles.len() - 1)
                } else {
                    t.clone()
                }
            })
            .unwrap_or_else(|| format!("Session {}", max_existing_num + (idx as i64) + 1));
        let block_title = format!("{course_title} · {summary_label}")
            .chars()
            .take(155)
            .collect::<String>();

        tx.execute(
            "INSERT INTO plan_blocks (id, title, category, start_sec, end_sec, completed, series_id, actual_elapsed_sec)
             VALUES (?1, ?2, 'Learning', ?3, ?4, 0, ?5, 0)",
            params![&block_id, &block_title, sess.start_sec, sess.end_sec, &series_id],
        )
        .map_err(|e| e.to_string())?;

        let sess_id = new_entity_id("extsess");
        let lids_json = serde_json::to_string(&sess.lesson_ids).map_err(|e| e.to_string())?;
        let ltitles_json = serde_json::to_string(&sess.lesson_titles).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO external_course_sessions (
                id, course_id, plan_block_id, session_number, lesson_ids_json, lesson_titles_json,
                scheduled_start_sec, scheduled_end_sec, scheduled_date_local, duration_minutes, status,
                created_at_utc, updated_at_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'scheduled', ?11, ?11)",
            params![
                &sess_id,
                &input.course_id,
                &block_id,
                max_existing_num + (idx as i64) + 1,
                &lids_json,
                &ltitles_json,
                sess.start_sec,
                sess.end_sec,
                &sess.scheduled_date_local,
                sess.duration_minutes.max(1),
                &now,
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.execute(
        "UPDATE external_courses
         SET daily_minutes = ?1, preferred_time_local = ?2, selected_weekdays_json = ?3,
             start_date_local = ?4, deadline_date_local = ?5, updated_at_utc = ?6
         WHERE id = ?7",
        params![
            daily_minutes,
            &preferred_time_local,
            &weekdays_json,
            &start_date_local,
            &deadline_date_local,
            &now,
            &input.course_id,
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn reschedule_coursera_session(
    store: &LearningStore,
    input: RescheduleCourseraSessionInput,
) -> Result<CourseraCourseAggregateDto, String> {
    if input.new_end_sec <= input.new_start_sec || input.new_start_sec < 0 {
        return Err("Invalid recovery slot time window.".into());
    }
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let pb_id: Option<String> = tx
        .query_row(
            "SELECT plan_block_id FROM external_course_sessions WHERE id = ?1 AND course_id = ?2",
            params![&input.session_id, &input.course_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .flatten();

    let conflict_exclude = pb_id.as_deref().unwrap_or("");
    if let Some(conflict_title) = personal_conflict(&tx, input.new_start_sec, input.new_end_sec, conflict_exclude)? {
        return Err(format!("Selected recovery slot overlaps \"{conflict_title}\"."));
    }
    if let Some(study_title) = study_conflict(&tx, input.new_start_sec, input.new_end_sec)? {
        return Err(format!("Selected recovery slot overlaps \"{study_title}\"."));
    }

    let updated = tx
        .execute(
            "UPDATE external_course_sessions
             SET scheduled_start_sec = ?1, scheduled_end_sec = ?2, scheduled_date_local = ?3, updated_at_utc = ?4
             WHERE id = ?5 AND course_id = ?6",
            params![
                input.new_start_sec,
                input.new_end_sec,
                input.new_scheduled_date_local.trim(),
                &now,
                &input.session_id,
                &input.course_id,
            ],
        )
        .map_err(|e| e.to_string())?;
    if updated == 0 {
        return Err("Study session not found.".into());
    }
    if let Some(pid) = pb_id {
        tx.execute(
            "UPDATE plan_blocks SET start_sec = ?1, end_sec = ?2 WHERE id = ?3",
            params![input.new_start_sec, input.new_end_sec, &pid],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan_store::{list_window, save_blocks, PlanBlock};

    fn temp_vault_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("me_coursera_test_{name}_{}", new_entity_id("dir")));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn validates_coursera_urls_and_rejects_spoofed_or_non_https() {
        let ok = validate_and_normalize_coursera_url(
            "https://coursera.org/learn/supervised-learning/?utm_source=test",
            true,
        )
        .unwrap();
        assert_eq!(ok.0, "https://www.coursera.org/learn/supervised-learning");
        assert_eq!(ok.1, "coursera:/learn/supervised-learning");

        let deep_link = validate_and_normalize_coursera_url(
            "https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5I/what-is-agentic-ai",
            true,
        )
        .unwrap();
        assert_eq!(deep_link.0, "https://www.coursera.org/learn/dlai-agentic-ai");
        assert_eq!(deep_link.1, "coursera:/learn/dlai-agentic-ai");

        let lesson_link = validate_and_normalize_coursera_url(
            "https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5I/what-is-agentic-ai",
            false,
        )
        .unwrap();
        assert!(lesson_link.0.ends_with("/lecture/q9A5I/what-is-agentic-ai"));

        for bad in [
            "http://www.coursera.org/learn/ml",
            "https://coursera.org.evil.com/learn/ml",
            "https://evilcoursera.org/learn/ml",
            "https://user:pass@www.coursera.org/learn/ml",
            "https://www.coursera.org/login",
            "https://www.coursera.org/",
        ] {
            assert!(
                validate_and_normalize_coursera_url(bad, true).is_err(),
                "expected rejection for {bad}"
            );
        }
    }

    #[test]
    fn bulk_curriculum_import_replaces_empty_placeholders_and_preserves_progress() {
        let dir = temp_vault_dir("bulk_import");
        let store = LearningStore::new(&dir);
        let created = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai".into(),
                title: "DLAI Agentic AI".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: None,
                daily_minutes: None,
                preferred_time_local: None,
                selected_weekdays: None,
                start_date_local: None,
                deadline_date_local: None,
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "Empty placeholder".into(),
                    lessons: vec![],
                }]),
            },
        )
        .unwrap();
        assert_eq!(created.canonical_url, "https://www.coursera.org/learn/dlai-agentic-ai");
        assert_eq!(
            created.entry_url.as_deref(),
            Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai")
        );

        let imported = import_coursera_curriculum(
            &store,
            ImportCourseraCurriculumInput {
                course_id: created.id.clone(),
                replace_existing: true,
                modules: vec![
                    InitialCourseraModuleInput {
                        title: "Module 1 · Foundations".into(),
                        lessons: vec![
                            InitialCourseraLessonInput {
                                title: "What is Agentic AI?".into(),
                                lesson_type: "video".into(),
                                estimated_minutes: Some(12),
                                external_url: None,
                            },
                            InitialCourseraLessonInput {
                                title: "Core concepts".into(),
                                lesson_type: "reading".into(),
                                estimated_minutes: Some(8),
                                external_url: None,
                            },
                        ],
                    },
                    InitialCourseraModuleInput {
                        title: "Module 2 · Agent workflows".into(),
                        lessons: vec![InitialCourseraLessonInput {
                            title: "Agent loops".into(),
                            lesson_type: "video".into(),
                            estimated_minutes: Some(20),
                            external_url: None,
                        }],
                    },
                ],
            },
        )
        .unwrap();
        assert_eq!(imported.modules.len(), 2);
        assert_eq!(imported.total_lessons_count, 3);
        assert_eq!(imported.remaining_estimated_minutes, 40);

        let first_lesson_id = imported.modules[0].lessons[0].id.clone();
        let completed = update_coursera_lesson_progress(
            &store,
            UpdateCourseraLessonProgressInput {
                course_id: created.id.clone(),
                lesson_id: first_lesson_id,
                progress_status: "completed".into(),
                actual_study_minutes: Some(12),
                confirm_completion: true,
            },
        )
        .unwrap();
        assert_eq!(completed.completed_lessons_count, 1);

        let unsafe_replace = import_coursera_curriculum(
            &store,
            ImportCourseraCurriculumInput {
                course_id: created.id.clone(),
                replace_existing: true,
                modules: vec![InitialCourseraModuleInput {
                    title: "Replacement".into(),
                    lessons: vec![],
                }],
            },
        );
        assert!(unsafe_replace.is_err(), "replacement must not erase learning history");

        let appended = import_coursera_curriculum(
            &store,
            ImportCourseraCurriculumInput {
                course_id: created.id.clone(),
                replace_existing: false,
                modules: vec![InitialCourseraModuleInput {
                    title: "Module 3 · Applied practice".into(),
                    lessons: vec![InitialCourseraLessonInput {
                        title: "Build an agent".into(),
                        lesson_type: "lab".into(),
                        estimated_minutes: Some(30),
                        external_url: None,
                    }],
                }],
            },
        )
        .unwrap();
        assert_eq!(appended.modules.len(), 3);
        assert_eq!(appended.total_lessons_count, 4);
        assert_eq!(appended.completed_lessons_count, 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn curriculum_progress_plan_integration_and_restart_persistence() {
        let dir = temp_vault_dir("full_lifecycle");
        let store = LearningStore::new(&dir);

        let created = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/machine-learning".into(),
                title: "Machine Learning Specialization".into(),
                instructor: Some("Andrew Ng".into()),
                description: Some("Supervised & unsupervised ML foundations.".into()),
                estimated_total_minutes: Some(120),
                daily_minutes: Some(45),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 3, 5]),
                start_date_local: Some("2026-12-21".into()),
                deadline_date_local: Some("2027-01-15".into()),
                initial_modules: Some(vec![
                    InitialCourseraModuleInput {
                        title: "Module 01 · Foundations".into(),
                        lessons: vec![
                            InitialCourseraLessonInput {
                                title: "Linear Regression".into(),
                                lesson_type: "video".into(),
                                estimated_minutes: Some(30),
                                external_url: Some("https://www.coursera.org/learn/machine-learning/lecture/1".into()),
                            },
                            InitialCourseraLessonInput {
                                title: "Cost Function Lab".into(),
                                lesson_type: "lab".into(),
                                estimated_minutes: Some(30),
                                external_url: None,
                            },
                        ],
                    },
                    InitialCourseraModuleInput {
                        title: "Module 02 · Classification".into(),
                        lessons: vec![InitialCourseraLessonInput {
                            title: "Logistic Regression".into(),
                            lesson_type: "reading".into(),
                            estimated_minutes: Some(60),
                            external_url: None,
                        }],
                    },
                ]),
            },
        )
        .unwrap();

        assert_eq!(created.modules.len(), 2);
        assert_eq!(created.total_lessons_count, 3);
        assert_eq!(created.progress_percent, 0);

        // Reject duplicate course URL (even without www & with utm param)
        let dup = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://coursera.org/learn/machine-learning?utm_source=abc".into(),
                title: "Dup ML".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: None,
                daily_minutes: None,
                preferred_time_local: None,
                selected_weekdays: None,
                start_date_local: None,
                deadline_date_local: None,
                initial_modules: None,
            },
        );
        assert!(dup.is_err());

        // Require explicit confirmation before completing lesson
        let l1_id = created.modules[0].lessons[0].id.clone();
        let l2_id = created.modules[0].lessons[1].id.clone();
        let l3_id = created.modules[1].lessons[0].id.clone();
        assert!(update_coursera_lesson_progress(
            &store,
            UpdateCourseraLessonProgressInput {
                course_id: created.id.clone(),
                lesson_id: l1_id.clone(),
                progress_status: "completed".into(),
                actual_study_minutes: Some(28),
                confirm_completion: false,
            }
        )
        .is_err());

        let after_complete = update_coursera_lesson_progress(
            &store,
            UpdateCourseraLessonProgressInput {
                course_id: created.id.clone(),
                lesson_id: l1_id.clone(),
                progress_status: "completed".into(),
                actual_study_minutes: Some(28),
                confirm_completion: true,
            },
        )
        .unwrap();
        assert_eq!(after_complete.completed_lessons_count, 1);
        assert_eq!(after_complete.progress_percent, 25); // 30 / 120 = 25%
        assert_eq!(after_complete.actual_study_minutes_total, 28);

        // Verify zero progression outbox events emitted automatically for Coursera
        {
            let conn = store.open_conn().unwrap();
            let xp_rows: i64 = conn
                .query_row("SELECT COUNT(*) FROM progression_outbox", [], |r| r.get(0))
                .unwrap();
            assert_eq!(xp_rows, 0);
        }

        // Save conflicting personal block and ensure schedule confirmation detects conflict
        let day_start = 1_797_879_600i64; // arbitrary valid future timestamp
        save_blocks(
            &store,
            vec![serde_json::from_value::<PlanBlock>(serde_json::json!({
                "id": "conflict_block_1",
                "title": "Existing Meeting",
                "category": "Work",
                "startSec": day_start,
                "endSec": day_start + 3600,
                "seriesId": null
            }))
            .unwrap()],
        )
        .unwrap();

        let conflict_attempt = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 45,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1, 3, 5],
                start_date_local: "2026-12-21".into(),
                deadline_date_local: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![l2_id.clone()],
                    lesson_titles: vec!["Cost Function Lab".into()],
                    start_sec: day_start + 600,
                    end_sec: day_start + 2400,
                    scheduled_date_local: "2026-12-21".into(),
                    duration_minutes: 30,
                }],
            },
        );
        assert!(conflict_attempt.is_err());

        // Schedule cleanly in non-conflicting slots & verify Plan integration
        let slot1_start = day_start + 7200;
        let slot2_start = day_start + 86_400 + 7200;
        let scheduled = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 45,
                preferred_time_local: "21:00".into(),
                selected_weekdays: vec![1, 3, 5],
                start_date_local: "2026-12-21".into(),
                deadline_date_local: None,
                sessions: vec![
                    SaveCourseraScheduleBlockInput {
                        session_number: 1,
                        lesson_ids: vec![l2_id.clone()],
                        lesson_titles: vec!["Cost Function Lab".into()],
                        start_sec: slot1_start,
                        end_sec: slot1_start + 1800,
                        scheduled_date_local: "2026-12-21".into(),
                        duration_minutes: 30,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 2,
                        lesson_ids: vec![l3_id.clone()],
                        lesson_titles: vec!["Logistic Regression".into()],
                        start_sec: slot2_start,
                        end_sec: slot2_start + 3600,
                        scheduled_date_local: "2026-12-22".into(),
                        duration_minutes: 60,
                    },
                ],
            },
        )
        .unwrap();
        assert_eq!(scheduled.sessions.len(), 2);

        let window = list_window(&store, day_start - 100, slot2_start + 7200).unwrap();
        let ext_items: Vec<_> = window
            .iter()
            .filter(|i| i.external_course_id.as_deref() == Some(created.id.as_str()))
            .collect();
        assert_eq!(ext_items.len(), 2);

        // Complete l2 -> Session 1 auto-completes; regenerate future schedule preserves Session 1 history
        let after_l2 = update_coursera_lesson_progress(
            &store,
            UpdateCourseraLessonProgressInput {
                course_id: created.id.clone(),
                lesson_id: l2_id,
                progress_status: "completed".into(),
                actual_study_minutes: Some(30),
                confirm_completion: true,
            },
        )
        .unwrap();
        assert_eq!(after_l2.sessions[0].status, "completed");

        let regenerated = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 60,
                preferred_time_local: "20:00".into(),
                selected_weekdays: vec![2, 4],
                start_date_local: "2026-12-23".into(),
                deadline_date_local: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![l3_id],
                    lesson_titles: vec!["Logistic Regression".into()],
                    start_sec: slot2_start + 86_400,
                    end_sec: slot2_start + 86_400 + 3600,
                    scheduled_date_local: "2026-12-23".into(),
                    duration_minutes: 60,
                }],
            },
        )
        .unwrap();
        assert_eq!(regenerated.sessions.len(), 2);
        assert_eq!(regenerated.sessions[0].status, "completed");

        // Reopen store to verify full SQLCipher restart persistence
        drop(store);
        let reopened_store = LearningStore::new(&dir);
        let reloaded = list_coursera_courses(&reopened_store).unwrap();
        assert_eq!(reloaded.len(), 1);
        assert_eq!(reloaded[0].completed_lessons_count, 2);
        assert_eq!(reloaded[0].sessions.len(), 2);

        // Delete with confirmation cleans up course + uncompleted plan blocks
        delete_coursera_course(&reopened_store, &created.id, true).unwrap();
        assert!(list_coursera_courses(&reopened_store).unwrap().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn completing_a_split_long_lesson_cancels_unused_future_parts() {
        let dir = temp_vault_dir("split_lesson_parts");
        let store = LearningStore::new(&dir);
        let created = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai".into(),
                title: "Agentic AI".into(),
                instructor: Some("Andrew Ng".into()),
                description: None,
                estimated_total_minutes: Some(180),
                daily_minutes: Some(60),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 2, 3]),
                start_date_local: Some("2026-12-15".into()),
                deadline_date_local: None,
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "Reflection Design Pattern".into(),
                    lessons: vec![InitialCourseraLessonInput {
                        title: "M2 Graded Lab".into(),
                        lesson_type: "assignment".into(),
                        estimated_minutes: Some(180),
                        external_url: None,
                    }],
                }]),
            },
        )
        .unwrap();

        let lesson_id = created.modules[0].lessons[0].id.clone();
        let now = current_epoch_sec();
        let first_start = now - 7_200;
        let second_start = now + 3_600;
        let third_start = now + 86_400 + 3_600;

        let scheduled = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 60,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1, 2, 3],
                start_date_local: "2026-12-15".into(),
                deadline_date_local: None,
                sessions: vec![
                    SaveCourseraScheduleBlockInput {
                        session_number: 1,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["M2 Graded Lab · Part 1".into()],
                        start_sec: first_start,
                        end_sec: first_start + 3_600,
                        scheduled_date_local: "2026-12-15".into(),
                        duration_minutes: 60,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 2,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["M2 Graded Lab · Part 2".into()],
                        start_sec: second_start,
                        end_sec: second_start + 3_600,
                        scheduled_date_local: "2026-12-16".into(),
                        duration_minutes: 60,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 3,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["M2 Graded Lab · Part 3".into()],
                        start_sec: third_start,
                        end_sec: third_start + 3_600,
                        scheduled_date_local: "2026-12-17".into(),
                        duration_minutes: 60,
                    },
                ],
            },
        )
        .unwrap();
        assert_eq!(scheduled.sessions.len(), 3);

        let completed = update_coursera_lesson_progress(
            &store,
            UpdateCourseraLessonProgressInput {
                course_id: created.id.clone(),
                lesson_id,
                progress_status: "completed".into(),
                actual_study_minutes: Some(180),
                confirm_completion: true,
            },
        )
        .unwrap();

        assert_eq!(completed.sessions[0].status, "completed");
        assert_eq!(completed.sessions[1].status, "skipped");
        assert_eq!(completed.sessions[2].status, "skipped");

        let plan_window = list_window(&store, now - 86_400, now + 3 * 86_400).unwrap();
        let course_blocks: Vec<_> = plan_window
            .iter()
            .filter(|block| block.external_course_id.as_deref() == Some(created.id.as_str()))
            .collect();
        assert_eq!(course_blocks.len(), 1, "only the already-started part remains in Plan history");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn coursera_session_exposes_persisted_plan_elapsed_time() {
        let dir = temp_vault_dir("session_elapsed_time");
        let store = LearningStore::new(&dir);
        let created = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai".into(),
                title: "Agentic AI".into(),
                instructor: Some("Andrew Ng".into()),
                description: None,
                estimated_total_minutes: Some(30),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![3]),
                start_date_local: Some("2026-12-16".into()),
                deadline_date_local: None,
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "Introduction to Agentic Workflows".into(),
                    lessons: vec![InitialCourseraLessonInput {
                        title: "Welcome!".into(),
                        lesson_type: "video".into(),
                        estimated_minutes: Some(2),
                        external_url: None,
                    }],
                }]),
            },
        ).unwrap();
        let lesson_id = created.modules[0].lessons[0].id.clone();
        let start = current_epoch_sec() + 3_600;
        let scheduled = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 30,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![3],
                start_date_local: "2026-12-16".into(),
                deadline_date_local: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![lesson_id],
                    lesson_titles: vec!["Welcome!".into()],
                    start_sec: start,
                    end_sec: start + 1_800,
                    scheduled_date_local: "2026-12-16".into(),
                    duration_minutes: 30,
                }],
            },
        ).unwrap();
        let plan_block_id = scheduled.sessions[0].plan_block_id.clone().unwrap();
        crate::plan_store::add_elapsed(&store, &plan_block_id, 60).unwrap();
        crate::plan_store::add_elapsed(&store, &plan_block_id, 30).unwrap();
        let refreshed = get_coursera_course(&store, &created.id).unwrap();
        assert_eq!(refreshed.sessions[0].actual_elapsed_seconds, 90);
        assert_eq!(refreshed.tracked_study_minutes_total, 1);
        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

}
