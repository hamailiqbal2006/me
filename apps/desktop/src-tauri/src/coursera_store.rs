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

pub(crate) fn unix_to_utc_iso(sec: i64) -> String {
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

pub(crate) fn now_utc_iso() -> String {
    unix_to_utc_iso(current_epoch_sec())
}

const VALID_LESSON_TYPES: &[&str] = &["video", "reading", "quiz", "assignment", "lab", "other"];
const VALID_PROGRESS_STATES: &[&str] = &["not_started", "in_progress", "completed", "skipped"];
const VALID_COURSE_STATES: &[&str] = &["active", "paused", "completed", "archived"];
const VALID_URL_VERIFICATION_STATES: &[&str] = &[
    "missing",
    "unverified",
    "access_dependent",
    "user_confirmed",
    "provider_verified",
    "invalid",
];
const VALID_ACCESS_STATES: &[&str] = &[
    "unknown",
    "sign_in_required",
    "signing_in",
    "access_check_required",
    "user_confirmed",
    "provider_verified",
    "expired",
    "unavailable",
    "external_browser_required",
    "connection_error",
];
const VALID_AUTH_METHODS: &[&str] = &["email_password", "external_browser", "provider_oauth"];
const VALID_CURRICULUM_SOURCE_TYPES: &[&str] = &[
    "authorized_api",
    "snapshot",
    "learner_import",
    "manual",
    "partial",
    "unavailable",
];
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

pub fn is_valid_session_transition(from_status: &str, to_status: &str) -> bool {
    match from_status {
        "scheduled" => matches!(to_status, "running" | "missed" | "cancelled"),
        "running" => matches!(
            to_status,
            "paused" | "partial" | "completed" | "interrupted" | "cancelled"
        ),
        "paused" => matches!(
            to_status,
            "running" | "partial" | "completed" | "interrupted" | "cancelled"
        ),
        "interrupted" => matches!(
            to_status,
            "running" | "paused" | "partial" | "completed" | "cancelled"
        ),
        "missed" => matches!(to_status, "scheduled" | "running" | "cancelled"),
        "partial" | "completed" | "cancelled" => false,
        _ => false,
    }
}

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
    pub url_verification_status: String,
    pub progress_status: String,
    pub completed_at_utc: Option<String>,
    pub actual_study_minutes: Option<i64>,
    pub logged_study_seconds: i64,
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
pub struct CourseraSessionAllocationDto {
    pub id: String,
    pub session_id: String,
    pub course_id: String,
    pub lesson_id: String,
    pub lesson_title: String,
    pub sequence_index: i64,
    pub part_number: Option<i64>,
    pub allocated_minutes: i64,
    pub recorded_study_seconds: i64,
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
    pub allocations: Vec<CourseraSessionAllocationDto>,
    pub scheduled_start_sec: i64,
    pub scheduled_end_sec: i64,
    pub scheduled_date_local: String,
    pub timezone_id: String,
    pub duration_minutes: i64,
    pub planned_duration_minutes: i64,
    pub actual_elapsed_seconds: i64,
    pub status: String,
    pub target_achieved: bool,
    pub target_outcome: String,
    pub active_allocation_id: Option<String>,
    pub active_lesson_id: Option<String>,
    pub is_overdue: bool,
    pub started_at_utc: Option<String>,
    pub last_checkpoint_at_utc: Option<String>,
    pub finished_at_utc: Option<String>,
    pub version: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraCourseAggregateDto {
    pub id: String,
    pub platform: String,
    pub canonical_url: String,
    pub original_user_url: Option<String>,
    pub entry_url: Option<String>,
    pub normalized_course_key: String,
    pub title: String,
    pub instructor: Option<String>,
    pub description: Option<String>,
    pub estimated_total_minutes: Option<i64>,
    pub status: String,
    pub access_status: String,
    pub access_browser_profile_id: String,
    pub access_account_label: Option<String>,
    pub access_auth_method: Option<String>,
    pub access_last_error: Option<String>,
    pub access_confirmed_at_utc: Option<String>,
    pub access_expires_at_utc: Option<String>,
    pub curriculum_source_type: String,
    pub curriculum_snapshot_version: Option<String>,
    pub daily_minutes: i64,
    pub weekday_minutes: HashMap<String, i64>,
    pub preferred_time_local: String,
    pub selected_weekdays: Vec<u8>,
    pub rest_dates: Vec<String>,
    pub start_date_local: String,
    pub deadline_date_local: Option<String>,
    pub timezone_id: String,
    pub allow_lesson_splitting: bool,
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
    pub tracked_study_seconds_total: i64,
    pub next_lesson_id: Option<String>,
    pub next_lesson_title: Option<String>,
    pub next_scheduled_date_local: Option<String>,
    pub next_scheduled_start_sec: Option<i64>,
    pub overdue_sessions_count: usize,
    pub created_at_utc: String,
    pub updated_at_utc: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseraRecoveryOutcomeDto {
    pub recovered_count: usize,
    pub recovered_session_ids: Vec<String>,
    pub missed_reconciled_count: usize,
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
    pub original_url: Option<String>,
    pub title: String,
    pub instructor: Option<String>,
    pub description: Option<String>,
    pub estimated_total_minutes: Option<i64>,
    pub daily_minutes: Option<i64>,
    pub preferred_time_local: Option<String>,
    pub selected_weekdays: Option<Vec<u8>>,
    pub start_date_local: Option<String>,
    pub deadline_date_local: Option<String>,
    pub timezone_id: Option<String>,
    pub initial_modules: Option<Vec<InitialCourseraModuleInput>>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCourseraCurriculumInput {
    pub course_id: String,
    pub modules: Vec<InitialCourseraModuleInput>,
    pub replace_existing: bool,
    #[serde(default)]
    pub source_type: Option<String>,
    #[serde(default)]
    pub snapshot_version: Option<String>,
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
    pub weekday_minutes: Option<HashMap<String, i64>>,
    pub preferred_time_local: Option<String>,
    pub selected_weekdays: Option<Vec<u8>>,
    pub rest_dates: Option<Vec<String>>,
    pub start_date_local: Option<String>,
    pub deadline_date_local: Option<Option<String>>,
    pub timezone_id: Option<String>,
    pub allow_lesson_splitting: Option<bool>,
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
    pub url_verification_status: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCourseraLessonUrlInput {
    pub course_id: String,
    pub lesson_id: String,
    pub external_url: Option<String>,
    pub url_verification_status: String,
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
pub struct SaveCourseraAllocationInput {
    pub lesson_id: String,
    pub allocated_minutes: i64,
    pub part_number: Option<i64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCourseraScheduleBlockInput {
    pub session_number: i64,
    pub lesson_ids: Vec<String>,
    pub lesson_titles: Vec<String>,
    pub allocations: Option<Vec<SaveCourseraAllocationInput>>,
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
    pub weekday_minutes: Option<HashMap<String, i64>>,
    pub preferred_time_local: String,
    pub selected_weekdays: Vec<u8>,
    pub rest_dates: Option<Vec<String>>,
    pub start_date_local: String,
    pub deadline_date_local: Option<String>,
    pub timezone_id: Option<String>,
    pub allow_lesson_splitting: Option<bool>,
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

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartCourseraSessionInput {
    pub course_id: String,
    pub session_id: String,
    pub initial_lesson_id: Option<String>,
    pub checkpoint_id: Option<String>,
    pub expected_version: Option<i64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerSessionCheckpointInput {
    pub course_id: String,
    pub session_id: String,
    pub cumulative_elapsed_seconds: i64,
    pub checkpoint_id: String,
    pub expected_version: Option<i64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchCourseraActiveLessonInput {
    pub course_id: String,
    pub session_id: String,
    pub lesson_id: String,
    pub cumulative_elapsed_seconds: Option<i64>,
    pub checkpoint_id: String,
    pub expected_version: Option<i64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetCourseraCourseAccessInput {
    pub course_id: String,
    pub access_status: String,
    pub account_label: Option<String>,
    #[serde(default)]
    pub browser_profile_id: Option<String>,
    #[serde(default)]
    pub auth_method: Option<String>,
    #[serde(default)]
    pub last_error: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchCourseraAccountInput {
    #[serde(default)]
    pub browser_profile_id: Option<String>,
    pub new_account_label: Option<String>,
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

pub(crate) fn current_epoch_sec() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn clean_weekday_minutes(input: Option<HashMap<String, i64>>) -> HashMap<String, i64> {
    let mut out = HashMap::new();
    if let Some(map) = input {
        for (k, v) in map {
            if let Ok(day) = k.trim().parse::<u8>() {
                if day <= 6 {
                    out.insert(day.to_string(), v.clamp(15, 360));
                }
            }
        }
    }
    out
}

fn clean_rest_dates(input: Option<Vec<String>>) -> Vec<String> {
    let mut out: Vec<String> = input
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() == 10 && s.chars().all(|c| c.is_ascii_digit() || c == '-'))
        .collect();
    out.sort();
    out.dedup();
    out.truncate(120);
    out
}

fn clean_opt_timezone(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s.chars().count() <= 80 && !s.chars().any(|c| c.is_control()))
}

pub fn slugify_title_for_match(title: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in title.trim().to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    out
}

pub fn validate_lesson_url_for_course(
    raw: &str,
    expected_course_key: &str,
    require_lesson_item_path: bool,
) -> Result<String, String> {
    let (normalized_full, full_key) = validate_and_normalize_coursera_url(raw, false)?;
    let (normalized_home, course_key) = validate_and_normalize_coursera_url(raw, true)
        .map_err(|_| "Link must point to a Coursera course or lesson page.".to_string())?;
    if course_key != expected_course_key {
        return Err("This Coursera link belongs to a different course.".into());
    }
    if full_key.contains("action=enroll") || normalized_full.to_ascii_lowercase().contains("authmode=") {
        return Err("Sign-in and enrollment links cannot be saved as lesson URLs.".into());
    }
    if require_lesson_item_path && normalized_full == normalized_home {
        return Err("Open a specific video, reading, quiz, lab, or assignment before saving the lesson link.".into());
    }
    Ok(normalized_full)
}

fn assemble_course_aggregate(conn: &Connection, course_id: &str) -> Result<CourseraCourseAggregateDto, String> {
    let row = conn
        .query_row(
            "SELECT id, platform, canonical_url, normalized_course_key, title, instructor, description,
                    estimated_total_minutes, status, daily_minutes, preferred_time_local, selected_weekdays_json,
                    start_date_local, deadline_date_local, created_at_utc, updated_at_utc, entry_url,
                    original_user_url, timezone_id, curriculum_source_type, curriculum_snapshot_version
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
                    r.get::<_, Option<String>>(17)?,
                    r.get::<_, String>(18)?,
                    r.get::<_, String>(19)?,
                    r.get::<_, Option<String>>(20)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Coursera course not found.".to_string())?;

    let selected_weekdays: Vec<u8> = serde_json::from_str(&row.11).unwrap_or_else(|_| vec![1, 2, 3, 4, 5]);
    let now_sec = current_epoch_sec();
    let now_iso = unix_to_utc_iso(now_sec);

    let access_row: Option<(String, String, Option<String>, Option<String>, Option<String>, Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT access_status, browser_profile_id, account_label, auth_method, last_error, confirmed_at_utc, expires_at_utc
             FROM coursera_course_access WHERE course_id = ?1",
            params![course_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let pref_row: Option<(String, String, i64, String)> = conn
        .query_row(
            "SELECT weekday_minutes_json, rest_dates_json, allow_lesson_splitting, timezone_id
             FROM coursera_study_preferences WHERE course_id = ?1",
            params![course_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let (weekday_minutes, rest_dates, allow_lesson_splitting, pref_tz) = match pref_row {
        Some((wm_json, rd_json, split_flag, tz)) => (
            serde_json::from_str::<HashMap<String, i64>>(&wm_json).unwrap_or_default(),
            serde_json::from_str::<Vec<String>>(&rd_json).unwrap_or_default(),
            split_flag > 0,
            tz,
        ),
        None => (HashMap::new(), Vec::new(), true, row.18.clone()),
    };
    let effective_timezone_id = if row.18 == "UTC" && pref_tz != "UTC" { pref_tz } else { row.18.clone() };
    let (
        raw_access_status,
        access_browser_profile_id,
        access_account_label,
        access_auth_method,
        access_last_error,
        access_confirmed_at_utc,
        access_expires_at_utc,
    ) = access_row.unwrap_or_else(|| {
        ("unknown".to_string(), "coursera_default".to_string(), None, None, None, None, None)
    });
    let access_status = if raw_access_status == "user_confirmed"
        && access_expires_at_utc
            .as_deref()
            .is_some_and(|exp| exp <= now_iso.as_str())
    {
        "expired".to_string()
    } else {
        raw_access_status
    };

    let mut alloc_stmt = conn
        .prepare(
            "SELECT a.id, a.session_id, a.course_id, a.lesson_id, l.title, a.sequence_index,
                    a.part_number, a.allocated_minutes, a.recorded_study_seconds
             FROM coursera_session_allocations a
             JOIN external_course_lessons l ON l.id = a.lesson_id
             WHERE a.course_id = ?1
             ORDER BY a.session_id ASC, a.sequence_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let mut allocs_by_session: HashMap<String, Vec<CourseraSessionAllocationDto>> = HashMap::new();
    let alloc_rows = alloc_stmt
        .query_map(params![course_id], |r| {
            Ok(CourseraSessionAllocationDto {
                id: r.get(0)?,
                session_id: r.get(1)?,
                course_id: r.get(2)?,
                lesson_id: r.get(3)?,
                lesson_title: r.get(4)?,
                sequence_index: r.get(5)?,
                part_number: r.get(6)?,
                allocated_minutes: r.get(7)?,
                recorded_study_seconds: r.get::<_, i64>(8)?.max(0),
            })
        })
        .map_err(|e| e.to_string())?;
    for a_res in alloc_rows {
        let a = a_res.map_err(|e| e.to_string())?;
        allocs_by_session
            .entry(a.session_id.clone())
            .or_default()
            .push(a);
    }

    let mut sess_stmt = conn
        .prepare(
            "SELECT s.id, s.course_id, s.plan_block_id, s.session_number, s.lesson_ids_json, s.lesson_titles_json,
                    s.scheduled_start_sec, s.scheduled_end_sec, s.scheduled_date_local, s.timezone_id,
                    s.duration_minutes, s.actual_elapsed_seconds, s.status, s.target_achieved,
                    s.target_outcome, s.active_allocation_id, s.active_lesson_id,
                    s.started_at_utc, s.last_checkpoint_at_utc, s.finished_at_utc, s.version,
                    COALESCE(pb.actual_elapsed_sec, 0)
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
            let tz_id: String = r.get(9)?;
            let dur_min: i64 = r.get(10)?;
            let sess_elapsed: i64 = r.get(11)?;
            let status: String = r.get(12)?;
            let target_achieved_int: i64 = r.get(13)?;
            let target_outcome: String = r.get(14)?;
            let active_allocation_id: Option<String> = r.get(15)?;
            let active_lesson_id: Option<String> = r.get(16)?;
            let started_at_utc: Option<String> = r.get(17)?;
            let last_checkpoint_at_utc: Option<String> = r.get(18)?;
            let finished_at_utc: Option<String> = r.get(19)?;
            let version: i64 = r.get(20)?;
            let pb_elapsed: i64 = r.get(21)?;
            let allocations = allocs_by_session.remove(&id).unwrap_or_default();
            let lesson_ids: Vec<String> = if allocations.is_empty() {
                serde_json::from_str(&l_ids_json).unwrap_or_default()
            } else {
                allocations.iter().map(|a| a.lesson_id.clone()).collect()
            };
            let lesson_titles: Vec<String> = serde_json::from_str(&l_titles_json).unwrap_or_else(|_| {
                allocations.iter().map(|a| a.lesson_title.clone()).collect()
            });
            let actual_elapsed_seconds = sess_elapsed.max(pb_elapsed).max(0);
            let is_overdue = matches!(status.as_str(), "scheduled" | "missed") && end_sec < now_sec;
            let resolved_alloc = active_allocation_id.or_else(|| allocations.first().map(|a| a.id.clone()));
            let resolved_lesson = active_lesson_id.or_else(|| allocations.first().map(|a| a.lesson_id.clone()));
            Ok(CourseraStudySessionDto {
                id,
                course_id: cid,
                plan_block_id,
                session_number,
                lesson_ids,
                lesson_titles,
                allocations,
                scheduled_start_sec: start_sec,
                scheduled_end_sec: end_sec,
                scheduled_date_local: date_local,
                timezone_id: tz_id,
                duration_minutes: dur_min,
                planned_duration_minutes: dur_min,
                actual_elapsed_seconds,
                status,
                target_achieved: target_achieved_int > 0 && target_outcome == "achieved",
                target_outcome,
                active_allocation_id: resolved_alloc,
                active_lesson_id: resolved_lesson,
                is_overdue,
                started_at_utc,
                last_checkpoint_at_utc,
                finished_at_utc,
                version,
            })
        })
        .map_err(|e| e.to_string())?;
    for s_res in sess_rows {
        let s = s_res.map_err(|e| e.to_string())?;
        if !matches!(s.status.as_str(), "cancelled") {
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
                    external_url, url_verification_status, progress_status, completed_at_utc,
                    actual_study_minutes, logged_study_seconds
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
                url_verification_status: r.get(8)?,
                progress_status: r.get(9)?,
                completed_at_utc: r.get(10)?,
                actual_study_minutes: r.get(11)?,
                logged_study_seconds: r.get::<_, i64>(12)?.max(0),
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

    let next_sched_session = sessions
        .iter()
        .find(|s| matches!(s.status.as_str(), "running" | "paused" | "interrupted"))
        .or_else(|| sessions.iter().find(|s| s.status == "scheduled"));
    let overdue_sessions_count = sessions.iter().filter(|s| s.is_overdue).count();
    let tracked_study_seconds_total: i64 = sessions
        .iter()
        .map(|session| session.actual_elapsed_seconds.max(0))
        .sum();
    let tracked_study_minutes_total = tracked_study_seconds_total / 60;
    let next_lesson_id = next_lesson.map(|l| l.id.clone());
    let next_lesson_title = next_lesson.map(|l| l.title.clone());
    let next_scheduled_date_local = next_sched_session.map(|s| s.scheduled_date_local.clone());
    let next_scheduled_start_sec = next_sched_session.map(|s| s.scheduled_start_sec);

    Ok(CourseraCourseAggregateDto {
        id: row.0,
        platform: row.1,
        canonical_url: row.2,
        original_user_url: row.17,
        entry_url: row.16,
        normalized_course_key: row.3,
        title: row.4,
        instructor: row.5,
        description: row.6,
        estimated_total_minutes: row.7,
        status: row.8,
        access_status,
        access_browser_profile_id,
        access_account_label,
        access_auth_method,
        access_last_error,
        access_confirmed_at_utc,
        access_expires_at_utc,
        curriculum_source_type: row.19,
        curriculum_snapshot_version: row.20,
        daily_minutes: row.9,
        weekday_minutes,
        preferred_time_local: row.10,
        selected_weekdays,
        rest_dates,
        start_date_local: row.12,
        deadline_date_local: row.13,
        timezone_id: effective_timezone_id,
        allow_lesson_splitting,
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
        tracked_study_seconds_total,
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
    let raw_for_key = input.original_url.as_deref().unwrap_or(&input.url);
    let (canonical_url, normalized_key) = validate_and_normalize_coursera_url(&input.url, true)?;
    let (normalized_entry_url, _) = validate_and_normalize_coursera_url(raw_for_key, false)?;
    let original_user_url = clean_opt_text(Some(normalized_entry_url.clone()), 1024);
    let entry_url = if normalized_entry_url != canonical_url {
        Some(normalized_entry_url)
    } else {
        None
    };
    let timezone_id = clean_opt_text(input.timezone_id, 64).unwrap_or_else(|| "UTC".to_string());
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
            start_date_local, deadline_date_local, created_at_utc, updated_at_utc, entry_url,
            original_user_url, timezone_id
        ) VALUES (?1, 'coursera', ?2, ?3, ?4, ?5, ?6, ?7, 'active', ?8, ?9, ?10, ?11, ?12, ?13, ?13, ?14, ?15, ?16)",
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
            &original_user_url,
            &timezone_id,
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO coursera_course_access (course_id, access_status, updated_at_utc) VALUES (?1, 'unknown', ?2)",
        params![&course_id, &now],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO coursera_study_preferences (
            course_id, daily_minutes, weekday_minutes_json, selected_weekdays_json, rest_dates_json,
            preferred_time_local, start_date_local, deadline_date_local, timezone_id, allow_lesson_splitting, updated_at_utc
         ) VALUES (?1, ?2, '{}', ?3, '[]', ?4, ?5, ?6, ?7, 1, ?8)",
        params![&course_id, &daily_minutes, &weekdays_json, &preferred_time_local, &start_date_local, &deadline_date_local, &timezone_id, &now],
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
                let url_ver = if lesson_url.is_some() { "unverified" } else { "missing" };
                let est = l_in.estimated_minutes.filter(|v| *v > 0).map(|v| v.min(10_000));
                let lesson_id = new_entity_id("extles");
                tx.execute(
                    "INSERT INTO external_course_lessons (
                        id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                        external_url, url_verification_status, progress_status, completed_at_utc,
                        actual_study_minutes, logged_study_seconds, created_at_utc, updated_at_utc
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'not_started', NULL, NULL, 0, ?10, ?10)",
                    params![&lesson_id, &course_id, &module_id, l_idx as i64, &l_title, &lesson_type, &est, &lesson_url, url_ver, &now],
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

    let (course_key, original_user_url): (String, Option<String>) = tx
        .query_row(
            "SELECT normalized_course_key, original_user_url FROM external_courses WHERE id = ?1",
            params![&input.course_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Coursera course not found.".to_string())?;

    let matched_orig_slug = original_user_url.as_deref().and_then(|u| {
        let (_, k) = validate_and_normalize_coursera_url(u, false).ok()?;
        let (_, ck) = validate_and_normalize_coursera_url(u, true).ok()?;
        if ck == course_key && k != ck {
            let clean = u.split('?').next().unwrap_or(u).trim_end_matches('/');
            clean.split('/').last().map(slugify_title_for_match).filter(|s| !s.is_empty())
        } else {
            None
        }
    });

    let source_type = match input.source_type.as_deref().map(|s| s.trim().to_ascii_lowercase()) {
        Some(ref st) if VALID_CURRICULUM_SOURCE_TYPES.contains(&st.as_str()) => st.clone(),
        Some(_) => return Err("Unsupported curriculum source type.".into()),
        None => "learner_import".to_string(),
    };
    let snapshot_version = clean_opt_text(input.snapshot_version, 64);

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
            let (external_url, url_ver_status) = match lesson.external_url {
                Some(raw_url) if !raw_url.trim().is_empty() => {
                    let clean_url = validate_lesson_url_for_course(&raw_url, &course_key, false)?;
                    (Some(clean_url), "unverified")
                }
                _ => {
                    let title_slug = slugify_title_for_match(&lesson_title);
                    if let (Some(ref orig_url), Some(ref orig_slug)) = (&original_user_url, &matched_orig_slug) {
                        if !title_slug.is_empty() && &title_slug == orig_slug {
                            (Some(orig_url.clone()), "access_dependent")
                        } else {
                            (None, "missing")
                        }
                    } else {
                        (None, "missing")
                    }
                }
            };
            let estimated_minutes = lesson.estimated_minutes.filter(|minutes| *minutes > 0);
            tx.execute(
                "INSERT INTO external_course_lessons (
                    id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                    external_url, url_verification_status, progress_status, completed_at_utc,
                    actual_study_minutes, logged_study_seconds, created_at_utc, updated_at_utc
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'not_started', NULL, NULL, 0, ?10, ?10)",
                params![
                    &lesson_id,
                    &input.course_id,
                    &module_id,
                    lesson_index as i64,
                    &lesson_title,
                    &lesson_type,
                    &estimated_minutes,
                    &external_url,
                    url_ver_status,
                    &now,
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.execute(
        "UPDATE external_courses
         SET curriculum_source_type = ?1,
             curriculum_snapshot_version = COALESCE(?2, curriculum_snapshot_version),
             updated_at_utc = ?3
         WHERE id = ?4",
        params![&source_type, &snapshot_version, &now, &input.course_id],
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
    if let Some(tz) = clean_opt_timezone(input.timezone_id) {
        conn.execute(
            "UPDATE external_courses SET timezone_id = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![&tz, &now, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    }
    if input.weekday_minutes.is_some() || input.rest_dates.is_some() || input.allow_lesson_splitting.is_some() {
        let wm = input.weekday_minutes.map(|m| clean_weekday_minutes(Some(m)));
        let rd = input.rest_dates.map(|r| clean_rest_dates(Some(r)));
        if let Some(wm_map) = wm {
            let wm_json = serde_json::to_string(&wm_map).map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE coursera_study_preferences SET weekday_minutes_json = ?1, updated_at_utc = ?2 WHERE course_id = ?3",
                params![&wm_json, &now, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(rd_vec) = rd {
            let rd_json = serde_json::to_string(&rd_vec).map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE coursera_study_preferences SET rest_dates_json = ?1, updated_at_utc = ?2 WHERE course_id = ?3",
                params![&rd_json, &now, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(split) = input.allow_lesson_splitting {
            conn.execute(
                "UPDATE coursera_study_preferences SET allow_lesson_splitting = ?1, updated_at_utc = ?2 WHERE course_id = ?3",
                params![if split { 1i64 } else { 0i64 }, &now, &input.course_id],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    // Keep coursera_study_preferences mirrored from external_courses core fields cleanly.
    conn.execute(
        "INSERT INTO coursera_study_preferences (
            course_id, daily_minutes, weekday_minutes_json, selected_weekdays_json, rest_dates_json,
            preferred_time_local, start_date_local, deadline_date_local, timezone_id, allow_lesson_splitting, updated_at_utc
         )
         SELECT id, daily_minutes, '{}', selected_weekdays_json, '[]', preferred_time_local, start_date_local, deadline_date_local, timezone_id, 1, updated_at_utc
         FROM external_courses WHERE id = ?1
         ON CONFLICT(course_id) DO UPDATE SET
            daily_minutes = excluded.daily_minutes,
            selected_weekdays_json = excluded.selected_weekdays_json,
            preferred_time_local = excluded.preferred_time_local,
            start_date_local = excluded.start_date_local,
            deadline_date_local = excluded.deadline_date_local,
            timezone_id = excluded.timezone_id,
            updated_at_utc = excluded.updated_at_utc",
        params![&input.course_id],
    )
    .map_err(|e| e.to_string())?;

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
    let requested_ver = match input.url_verification_status {
        Some(ref raw) => {
            let norm = raw.trim().to_ascii_lowercase();
            if !VALID_URL_VERIFICATION_STATES.contains(&norm.as_str()) {
                return Err("Invalid lesson URL verification status.".into());
            }
            Some(norm)
        }
        None => None,
    };
    let effective_ver = if external_url.is_none() {
        "missing".to_string()
    } else {
        requested_ver.unwrap_or_else(|| "unverified".to_string())
    };

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let expected_course_key: String = conn
        .query_row(
            "SELECT normalized_course_key FROM external_courses WHERE id = ?1",
            params![&input.course_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Coursera course not found.".to_string())?;
    if let Some(ref clean) = external_url {
        let require_item = matches!(effective_ver.as_str(), "user_confirmed" | "provider_verified");
        validate_lesson_url_for_course(clean, &expected_course_key, require_item)?;
    }
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(lid) = input.lesson_id {
        let updated = tx
            .execute(
                "UPDATE external_course_lessons
                 SET title = ?1, lesson_type = ?2, estimated_minutes = ?3, external_url = ?4,
                     url_verification_status = ?5, updated_at_utc = ?6
                 WHERE id = ?7 AND course_id = ?8",
                params![&title, &lesson_type, &estimated_minutes, &external_url, &effective_ver, &now, &lid, &input.course_id],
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
                external_url, url_verification_status, progress_status, completed_at_utc,
                actual_study_minutes, logged_study_seconds, created_at_utc, updated_at_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'not_started', NULL, NULL, 0, ?10, ?10)",
            params![&new_id, &input.course_id, &input.module_id, next_idx, &title, &lesson_type, &estimated_minutes, &external_url, &effective_ver, &now],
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

    let updated = if let Some(mins) = actual_minutes {
        let mins_sec = mins * 60;
        tx.execute(
            "UPDATE external_course_lessons
             SET progress_status = ?1, completed_at_utc = ?2, actual_study_minutes = ?3,
                 logged_study_seconds = MAX(logged_study_seconds, ?4), updated_at_utc = ?5
             WHERE id = ?6 AND course_id = ?7",
            params![&status, &completed_at, mins, mins_sec, &now, &input.lesson_id, &input.course_id],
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

    // Resolve pending scheduled/missed blocks after a lesson is completed or skipped.
    // A long Coursera item may appear in several time-boxed sessions sharing one lesson ID:
    // sessions already started become completed, while unused future parts become cancelled
    // and are removed from ME Plan. Historical finished/tracked sessions remain preserved.
    let now_sec = current_epoch_sec();
    let incomplete_sessions: Vec<(String, Option<String>, String, i64, i64, i64)> = {
        let mut s = tx
            .prepare(
                "SELECT s.id, s.plan_block_id, s.lesson_ids_json, s.scheduled_start_sec,
                        COALESCE(pb.completed, 0), s.actual_elapsed_seconds
                 FROM external_course_sessions s
                 LEFT JOIN plan_blocks pb ON pb.id = s.plan_block_id
                 WHERE s.course_id = ?1 AND s.status IN ('scheduled', 'missed')",
            )
            .map_err(|e| e.to_string())?;
        let rows = s
            .query_map(params![&input.course_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };

    let mut session_counts_by_lesson: HashMap<String, usize> = HashMap::new();
    for (_, _, lids_json, _, _, _) in &incomplete_sessions {
        let lesson_ids: Vec<String> = serde_json::from_str(lids_json).unwrap_or_default();
        for lesson_id in lesson_ids {
            *session_counts_by_lesson.entry(lesson_id).or_insert(0) += 1;
        }
    }

    for (sess_id, pb_id, lids_json, scheduled_start_sec, plan_block_completed, elapsed_sec) in incomplete_sessions {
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
            if !is_split_part || scheduled_start_sec <= now_sec || plan_block_completed > 0 || elapsed_sec > 0 {
                tx.execute(
                    "UPDATE external_course_sessions
                     SET status = 'completed', finished_at_utc = COALESCE(finished_at_utc, ?1),
                         version = version + 1, updated_at_utc = ?1
                     WHERE id = ?2",
                    params![&now, &sess_id],
                )
                .map_err(|e| e.to_string())?;
                if let Some(pid) = pb_id {
                    tx.execute("UPDATE plan_blocks SET completed = 1 WHERE id = ?1", params![&pid])
                        .map_err(|e| e.to_string())?;
                }
            } else {
                tx.execute(
                    "UPDATE external_course_sessions
                     SET status = 'cancelled', finished_at_utc = COALESCE(finished_at_utc, ?1),
                         version = version + 1, updated_at_utc = ?1
                     WHERE id = ?2",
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
    let (course_title, existing_timezone): (String, String) = conn
        .query_row(
            "SELECT title, timezone_id FROM external_courses WHERE id = ?1",
            params![&input.course_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Coursera course not found.".to_string())?;
    let course_timezone = clean_opt_timezone(input.timezone_id.clone()).unwrap_or(existing_timezone);
    let weekday_minutes = clean_weekday_minutes(input.weekday_minutes.clone());
    let weekday_minutes_json = serde_json::to_string(&weekday_minutes).map_err(|e| e.to_string())?;
    let rest_dates = clean_rest_dates(input.rest_dates.clone());
    let rest_dates_json = serde_json::to_string(&rest_dates).map_err(|e| e.to_string())?;
    let allow_splitting = input.allow_lesson_splitting.unwrap_or(true);

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Preserve all finished (completed/partial), active (running/paused/interrupted),
    // and time-tracked sessions + their historical Plan blocks. Replace ONLY untouched
    // pending (scheduled/missed) sessions with 0 elapsed seconds and no finish timestamp.
    let stale_pb_ids: Vec<String> = {
        let mut stmt = tx
            .prepare(
                "SELECT s.plan_block_id FROM external_course_sessions s
                 LEFT JOIN plan_blocks pb ON pb.id = s.plan_block_id
                 WHERE s.course_id = ?1
                   AND s.status IN ('scheduled', 'missed')
                   AND s.actual_elapsed_seconds = 0
                   AND s.finished_at_utc IS NULL
                   AND COALESCE(pb.completed, 0) = 0
                   AND s.plan_block_id IS NOT NULL",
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
        "DELETE FROM external_course_sessions
         WHERE course_id = ?1
           AND status IN ('scheduled', 'missed')
           AND actual_elapsed_seconds = 0
           AND finished_at_utc IS NULL",
        params![&input.course_id],
    )
    .map_err(|e| e.to_string())?;

    for pb_id in stale_pb_ids {
        tx.execute(
            "DELETE FROM plan_blocks WHERE id = ?1 AND completed = 0 AND actual_elapsed_sec = 0",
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
        for prev in &input.sessions[..idx] {
            if sess.start_sec < prev.end_sec && prev.start_sec < sess.end_sec {
                return Err(format!(
                    "Proposed session {} overlaps session {}.",
                    sess.session_number, prev.session_number
                ));
            }
        }

        let session_ordinal = max_existing_num + (idx as i64) + 1;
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
            .unwrap_or_else(|| format!("Session {session_ordinal}"));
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
        let planned_mins = sess.duration_minutes.max(1);
        let lids_json = serde_json::to_string(&sess.lesson_ids).map_err(|e| e.to_string())?;
        let ltitles_json = serde_json::to_string(&sess.lesson_titles).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO external_course_sessions (
                id, course_id, plan_block_id, session_number, lesson_ids_json, lesson_titles_json,
                scheduled_start_sec, scheduled_end_sec, scheduled_date_local, timezone_id,
                duration_minutes, actual_elapsed_seconds, status, target_achieved,
                started_at_utc, last_checkpoint_at_utc, finished_at_utc, version,
                created_at_utc, updated_at_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, 'scheduled', 0, NULL, NULL, NULL, 1, ?12, ?12)",
            params![
                &sess_id,
                &input.course_id,
                &block_id,
                session_ordinal,
                &lids_json,
                &ltitles_json,
                sess.start_sec,
                sess.end_sec,
                &sess.scheduled_date_local,
                &course_timezone,
                planned_mins,
                &now,
            ],
        )
        .map_err(|e| e.to_string())?;

        // Persist relational session -> lesson allocations (M:N) & initialize active allocation.
        let mut first_alloc: Option<(String, String)> = None;
        if let Some(ref allocs) = sess.allocations.as_ref().filter(|a| !a.is_empty()) {
            for (seq_idx, alloc) in allocs.iter().enumerate() {
                let owns_lesson: i64 = tx
                    .query_row(
                        "SELECT COUNT(*) FROM external_course_lessons WHERE id = ?1 AND course_id = ?2",
                        params![&alloc.lesson_id, &input.course_id],
                        |r| r.get(0),
                    )
                    .map_err(|e| e.to_string())?;
                if owns_lesson == 0 {
                    return Err("Session allocation references a lesson outside this course.".into());
                }
                let alloc_id = new_entity_id("extalloc");
                if first_alloc.is_none() {
                    first_alloc = Some((alloc_id.clone(), alloc.lesson_id.clone()));
                }
                tx.execute(
                    "INSERT INTO coursera_session_allocations (
                        id, session_id, course_id, lesson_id, sequence_index, part_number,
                        allocated_minutes, recorded_study_seconds, created_at_utc, updated_at_utc
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?8)",
                    params![
                        &alloc_id,
                        &sess_id,
                        &input.course_id,
                        &alloc.lesson_id,
                        seq_idx as i64,
                        alloc.part_number,
                        alloc.allocated_minutes.max(1),
                        &now,
                    ],
                )
                .map_err(|e| e.to_string())?;
            }
        } else if !sess.lesson_ids.is_empty() {
            let count = sess.lesson_ids.len() as i64;
            let base_mins = (planned_mins / count).max(1);
            let rem = (planned_mins - base_mins * count).max(0);
            for (seq_idx, lid) in sess.lesson_ids.iter().enumerate() {
                let owns_lesson: i64 = tx
                    .query_row(
                        "SELECT COUNT(*) FROM external_course_lessons WHERE id = ?1 AND course_id = ?2",
                        params![lid, &input.course_id],
                        |r| r.get(0),
                    )
                    .map_err(|e| e.to_string())?;
                if owns_lesson == 0 {
                    return Err("Scheduled session references a lesson outside this course.".into());
                }
                let alloc_mins = if seq_idx == 0 { base_mins + rem } else { base_mins };
                let alloc_id = new_entity_id("extalloc");
                if first_alloc.is_none() {
                    first_alloc = Some((alloc_id.clone(), lid.clone()));
                }
                tx.execute(
                    "INSERT INTO coursera_session_allocations (
                        id, session_id, course_id, lesson_id, sequence_index, part_number,
                        allocated_minutes, recorded_study_seconds, created_at_utc, updated_at_utc
                     ) VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, 0, ?7, ?7)",
                    params![&alloc_id, &sess_id, &input.course_id, lid, seq_idx as i64, alloc_mins, &now],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        if let Some((first_alloc_id, first_lesson_id)) = first_alloc {
            tx.execute(
                "UPDATE external_course_sessions
                 SET active_allocation_id = ?1, active_lesson_id = ?2
                 WHERE id = ?3",
                params![&first_alloc_id, &first_lesson_id, &sess_id],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.execute(
        "UPDATE external_courses
         SET daily_minutes = ?1, preferred_time_local = ?2, selected_weekdays_json = ?3,
             start_date_local = ?4, deadline_date_local = ?5, timezone_id = ?6, updated_at_utc = ?7
         WHERE id = ?8",
        params![
            daily_minutes,
            &preferred_time_local,
            &weekdays_json,
            &start_date_local,
            &deadline_date_local,
            &course_timezone,
            &now,
            &input.course_id,
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO coursera_study_preferences (
            course_id, daily_minutes, weekday_minutes_json, selected_weekdays_json, rest_dates_json,
            preferred_time_local, start_date_local, deadline_date_local, timezone_id, allow_lesson_splitting, updated_at_utc
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(course_id) DO UPDATE SET
            daily_minutes = excluded.daily_minutes,
            weekday_minutes_json = excluded.weekday_minutes_json,
            selected_weekdays_json = excluded.selected_weekdays_json,
            rest_dates_json = excluded.rest_dates_json,
            preferred_time_local = excluded.preferred_time_local,
            start_date_local = excluded.start_date_local,
            deadline_date_local = excluded.deadline_date_local,
            timezone_id = excluded.timezone_id,
            allow_lesson_splitting = excluded.allow_lesson_splitting,
            updated_at_utc = excluded.updated_at_utc",
        params![
            &input.course_id,
            daily_minutes,
            &weekday_minutes_json,
            &weekdays_json,
            &rest_dates_json,
            &preferred_time_local,
            &start_date_local,
            &deadline_date_local,
            &course_timezone,
            if allow_splitting { 1i64 } else { 0i64 },
            &now,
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

    let row: Option<(Option<String>, String, i64, Option<String>)> = tx
        .query_row(
            "SELECT plan_block_id, status, actual_elapsed_seconds, finished_at_utc
             FROM external_course_sessions WHERE id = ?1 AND course_id = ?2",
            params![&input.session_id, &input.course_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let Some((pb_id, cur_status, cur_elapsed, finished_at)) = row else {
        return Err("Study session not found.".into());
    };
    if !matches!(cur_status.as_str(), "scheduled" | "missed") || cur_elapsed > 0 || finished_at.is_some() {
        return Err(format!("Cannot reschedule a session in status '{cur_status}' with recorded progress."));
    }
    if cur_status != "scheduled" && !is_valid_session_transition(&cur_status, "scheduled") {
        return Err(format!("Invalid transition from '{cur_status}' to 'scheduled'."));
    }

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
             SET scheduled_start_sec = ?1, scheduled_end_sec = ?2, scheduled_date_local = ?3,
                 status = 'scheduled', version = version + 1, updated_at_utc = ?4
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

fn sanitize_checkpoint_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 128 {
        return Err("Invalid timer checkpoint identifier.".into());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("Timer checkpoint identifier contains control characters.".into());
    }
    Ok(trimmed.to_string())
}

fn sanitize_account_label(raw: Option<String>) -> Result<Option<String>, String> {
    let Some(s) = raw else {
        return Ok(None);
    };
    let trimmed = s.trim().to_string();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > 80 {
        return Err("Account label must be 80 characters or fewer.".into());
    }
    if trimmed.chars().any(|c| c.is_control() || c == ';' || c == '=') {
        return Err("Account label contains disallowed characters.".into());
    }
    let lower = trimmed.to_ascii_lowercase();
    for forbidden in ["cookie", "password", "passwd", "secret", "token", "bearer", "cauth"] {
        if lower.contains(forbidden) {
            return Err("Account label must never contain credentials or session cookies.".into());
        }
    }
    Ok(Some(trimmed))
}

struct SessionLifecycleRow {
    plan_block_id: Option<String>,
    duration_minutes: i64,
    actual_elapsed_seconds: i64,
    status: String,
    started_at_utc: Option<String>,
    active_allocation_id: Option<String>,
    active_lesson_id: Option<String>,
    version: i64,
}

fn load_session_row_tx(
    tx: &rusqlite::Transaction<'_>,
    course_id: &str,
    session_id: &str,
) -> Result<SessionLifecycleRow, String> {
    tx.query_row(
        "SELECT plan_block_id, duration_minutes, actual_elapsed_seconds, status, started_at_utc,
                active_allocation_id, active_lesson_id, version
         FROM external_course_sessions
         WHERE id = ?1 AND course_id = ?2",
        params![session_id, course_id],
        |r| {
            Ok(SessionLifecycleRow {
                plan_block_id: r.get(0)?,
                duration_minutes: r.get(1)?,
                actual_elapsed_seconds: r.get(2)?,
                status: r.get(3)?,
                started_at_utc: r.get(4)?,
                active_allocation_id: r.get(5)?,
                active_lesson_id: r.get(6)?,
                version: r.get(7)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "Study session not found.".to_string())
}

fn resolve_session_allocation_tx(
    tx: &rusqlite::Transaction<'_>,
    session_id: &str,
    preferred_alloc_id: Option<&str>,
    preferred_lesson_id: Option<&str>,
) -> Result<Option<(String, String)>, String> {
    if let Some(lid) = preferred_lesson_id {
        if let Some(row) = tx
            .query_row(
                "SELECT id, lesson_id FROM coursera_session_allocations
                 WHERE session_id = ?1 AND lesson_id = ?2
                 ORDER BY sequence_index ASC LIMIT 1",
                params![session_id, lid],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?
        {
            return Ok(Some(row));
        }
    }
    if let Some(aid) = preferred_alloc_id {
        if let Some(row) = tx
            .query_row(
                "SELECT id, lesson_id FROM coursera_session_allocations
                 WHERE session_id = ?1 AND id = ?2 LIMIT 1",
                params![session_id, aid],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?
        {
            return Ok(Some(row));
        }
    }
    tx.query_row(
        "SELECT id, lesson_id FROM coursera_session_allocations
         WHERE session_id = ?1
         ORDER BY sequence_index ASC LIMIT 1",
        params![session_id],
        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn apply_elapsed_delta_tx(
    tx: &rusqlite::Transaction<'_>,
    session_id: &str,
    plan_block_id: Option<&str>,
    active_allocation_id: Option<&str>,
    delta_sec: i64,
    new_total_sec: i64,
    now: &str,
) -> Result<(), String> {
    if let Some(pb_id) = plan_block_id {
        tx.execute(
            "UPDATE plan_blocks SET actual_elapsed_sec = MAX(actual_elapsed_sec, ?1) WHERE id = ?2",
            params![new_total_sec, pb_id],
        )
        .map_err(|e| e.to_string())?;
    }

    if delta_sec <= 0 {
        return Ok(());
    }

    // Attribute elapsed seconds strictly to the active lesson allocation rather than
    // spreading time arbitrarily across all lessons in a multi-lesson session.
    let target = resolve_session_allocation_tx(tx, session_id, active_allocation_id, None)?;
    let Some((alloc_id, lesson_id)) = target else {
        return Ok(());
    };

    tx.execute(
        "UPDATE coursera_session_allocations
         SET recorded_study_seconds = recorded_study_seconds + ?1, updated_at_utc = ?2
         WHERE id = ?3",
        params![delta_sec, now, &alloc_id],
    )
    .map_err(|e| e.to_string())?;

    // Attribute logged study time onto the underlying lesson WITHOUT marking it completed.
    tx.execute(
        "UPDATE external_course_lessons
         SET logged_study_seconds = logged_study_seconds + ?1,
             actual_study_minutes = CAST((logged_study_seconds + ?1 + 30) / 60 AS INTEGER),
             updated_at_utc = ?2
         WHERE id = ?3",
        params![delta_sec, now, &lesson_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn assert_no_other_running_session_tx(
    tx: &rusqlite::Transaction<'_>,
    target_session_id: &str,
) -> Result<(), String> {
    let active_other: Option<String> = tx
        .query_row(
            "SELECT session_id FROM coursera_active_timer WHERE singleton_id = 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(other_id) = active_other {
        if other_id != target_session_id {
            let other_status: Option<String> = tx
                .query_row(
                    "SELECT status FROM external_course_sessions WHERE id = ?1",
                    params![&other_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if other_status.as_deref() == Some("running") {
                return Err("Another Coursera study session is already running. Pause or finish it first.".into());
            }
            // Clear stale singleton lock if referenced session is no longer running.
            tx.execute("DELETE FROM coursera_active_timer WHERE singleton_id = 1", [])
                .map_err(|e| e.to_string())?;
        }
    }
    let db_running_other: Option<String> = tx
        .query_row(
            "SELECT id FROM external_course_sessions WHERE status = 'running' AND id <> ?1 LIMIT 1",
            params![target_session_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if db_running_other.is_some() {
        return Err("Another Coursera study session is currently active. Pause or finish it first.".into());
    }
    Ok(())
}

fn checkpoint_exists_tx(
    tx: &rusqlite::Transaction<'_>,
    session_id: &str,
    checkpoint_id: &str,
) -> Result<bool, String> {
    let count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM coursera_timer_checkpoints WHERE session_id = ?1 AND checkpoint_id = ?2",
            params![session_id, checkpoint_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(count > 0)
}

pub fn start_coursera_session(
    store: &LearningStore,
    input: StartCourseraSessionInput,
) -> Result<CourseraCourseAggregateDto, String> {
    start_coursera_session_with_owner(store, input, None)
}

pub fn start_coursera_session_with_owner(
    store: &LearningStore,
    input: StartCourseraSessionInput,
    owner_instance_id: Option<&str>,
) -> Result<CourseraCourseAggregateDto, String> {
    let checkpoint_id = match input.checkpoint_id {
        Some(ref c) if !c.trim().is_empty() => Some(sanitize_checkpoint_id(c)?),
        _ => None,
    };

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if let Some(ref cid) = checkpoint_id {
        if checkpoint_exists_tx(&tx, &input.session_id, cid)? {
            drop(tx);
            return assemble_course_aggregate(&conn, &input.course_id);
        }
    }

    let row = load_session_row_tx(&tx, &input.course_id, &input.session_id)?;
    if let Some(expected) = input.expected_version {
        if row.version != expected {
            return Err("Session state changed concurrently. Reload and try again.".into());
        }
    }

    assert_no_other_running_session_tx(&tx, &input.session_id)?;

    let resolved = resolve_session_allocation_tx(
        &tx,
        &input.session_id,
        row.active_allocation_id.as_deref(),
        input.initial_lesson_id.as_deref(),
    )?;
    let (active_alloc_id, active_lesson_id) = match resolved {
        Some((aid, lid)) => (Some(aid), Some(lid)),
        None => (row.active_allocation_id.clone(), row.active_lesson_id.clone()),
    };

    if row.status == "running" {
        tx.execute(
            "INSERT OR REPLACE INTO coursera_active_timer (
                singleton_id, session_id, course_id, state, base_elapsed_seconds, started_at_utc,
                last_checkpoint_at_utc, owner_instance_id, active_allocation_id, active_lesson_id,
                last_switch_elapsed_seconds
             ) VALUES (1, ?1, ?2, 'running', ?3, COALESCE(?4, ?5), ?5, ?6, ?7, ?8, ?3)",
            params![
                &input.session_id,
                &input.course_id,
                row.actual_elapsed_seconds,
                &row.started_at_utc,
                &now,
                owner_instance_id,
                &active_alloc_id,
                &active_lesson_id,
            ],
        )
        .map_err(|e| e.to_string())?;
        if let Some(ref cid) = checkpoint_id {
            tx.execute(
                "INSERT INTO coursera_timer_checkpoints (checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc)
                 VALUES (?1, ?2, ?3, ?4, 0, 'start', ?5)",
                params![cid, &input.session_id, &input.course_id, row.actual_elapsed_seconds, &now],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        return assemble_course_aggregate(&conn, &input.course_id);
    }

    if !is_valid_session_transition(&row.status, "running") {
        return Err(format!("Cannot start a study session in status '{}'.", row.status));
    }

    let source_ev = if matches!(row.status.as_str(), "paused" | "interrupted") { "resume" } else { "start" };
    tx.execute(
        "UPDATE external_course_sessions
         SET status = 'running',
             active_allocation_id = ?1,
             active_lesson_id = ?2,
             started_at_utc = COALESCE(started_at_utc, ?3),
             last_checkpoint_at_utc = ?3,
             version = version + 1,
             updated_at_utc = ?3
         WHERE id = ?4 AND course_id = ?5",
        params![&active_alloc_id, &active_lesson_id, &now, &input.session_id, &input.course_id],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT OR REPLACE INTO coursera_active_timer (
            singleton_id, session_id, course_id, state, base_elapsed_seconds, started_at_utc,
            last_checkpoint_at_utc, owner_instance_id, active_allocation_id, active_lesson_id,
            last_switch_elapsed_seconds
         ) VALUES (1, ?1, ?2, 'running', ?3, COALESCE(?4, ?5), ?5, ?6, ?7, ?8, ?3)",
        params![
            &input.session_id,
            &input.course_id,
            row.actual_elapsed_seconds,
            &row.started_at_utc,
            &now,
            owner_instance_id,
            &active_alloc_id,
            &active_lesson_id,
        ],
    )
    .map_err(|e| e.to_string())?;

    if let Some(ref cid) = checkpoint_id {
        tx.execute(
            "INSERT INTO coursera_timer_checkpoints (checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc)
             VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)",
            params![cid, &input.session_id, &input.course_id, row.actual_elapsed_seconds, source_ev, &now],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn resume_coursera_session(
    store: &LearningStore,
    input: StartCourseraSessionInput,
) -> Result<CourseraCourseAggregateDto, String> {
    start_coursera_session_with_owner(store, input, None)
}

pub fn save_coursera_timer_checkpoint(
    store: &LearningStore,
    input: TimerSessionCheckpointInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let checkpoint_id = sanitize_checkpoint_id(&input.checkpoint_id)?;
    let requested_elapsed = input.cumulative_elapsed_seconds.max(0).min(86_400);

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if checkpoint_exists_tx(&tx, &input.session_id, &checkpoint_id)? {
        drop(tx);
        return assemble_course_aggregate(&conn, &input.course_id);
    }

    let row = load_session_row_tx(&tx, &input.course_id, &input.session_id)?;
    if let Some(expected) = input.expected_version {
        if row.version != expected {
            return Err("Session state changed concurrently during checkpoint save.".into());
        }
    }
    if !matches!(row.status.as_str(), "running" | "paused" | "interrupted") {
        return Err(format!("Cannot save timer checkpoint in status '{}'.", row.status));
    }

    let new_total = requested_elapsed.max(row.actual_elapsed_seconds);
    let delta = new_total - row.actual_elapsed_seconds;

    tx.execute(
        "INSERT INTO coursera_timer_checkpoints (checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc)
         VALUES (?1, ?2, ?3, ?4, ?5, 'tick', ?6)",
        params![&checkpoint_id, &input.session_id, &input.course_id, new_total, delta, &now],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "UPDATE external_course_sessions
         SET actual_elapsed_seconds = ?1, last_checkpoint_at_utc = ?2, version = version + 1, updated_at_utc = ?2
         WHERE id = ?3 AND course_id = ?4",
        params![new_total, &now, &input.session_id, &input.course_id],
    )
    .map_err(|e| e.to_string())?;

    if row.status == "running" {
        tx.execute(
            "UPDATE coursera_active_timer SET base_elapsed_seconds = ?1, last_checkpoint_at_utc = ?2 WHERE singleton_id = 1 AND session_id = ?3",
            params![new_total, &now, &input.session_id],
        )
        .map_err(|e| e.to_string())?;
    }

    apply_elapsed_delta_tx(
        &tx,
        &input.session_id,
        row.plan_block_id.as_deref(),
        row.active_allocation_id.as_deref(),
        delta,
        new_total,
        &now,
    )?;

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn pause_coursera_session(
    store: &LearningStore,
    input: TimerSessionCheckpointInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let checkpoint_id = sanitize_checkpoint_id(&input.checkpoint_id)?;
    let requested_elapsed = input.cumulative_elapsed_seconds.max(0).min(86_400);

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if checkpoint_exists_tx(&tx, &input.session_id, &checkpoint_id)? {
        drop(tx);
        return assemble_course_aggregate(&conn, &input.course_id);
    }

    let row = load_session_row_tx(&tx, &input.course_id, &input.session_id)?;
    if let Some(expected) = input.expected_version {
        if row.version != expected {
            return Err("Session state changed concurrently before pause.".into());
        }
    }
    if !is_valid_session_transition(&row.status, "paused") {
        return Err(format!("Cannot pause a study session in status '{}'.", row.status));
    }

    let new_total = requested_elapsed.max(row.actual_elapsed_seconds);
    let delta = new_total - row.actual_elapsed_seconds;

    tx.execute(
        "INSERT INTO coursera_timer_checkpoints (checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc)
         VALUES (?1, ?2, ?3, ?4, ?5, 'pause', ?6)",
        params![&checkpoint_id, &input.session_id, &input.course_id, new_total, delta, &now],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "UPDATE external_course_sessions
         SET status = 'paused', actual_elapsed_seconds = ?1, last_checkpoint_at_utc = ?2,
             version = version + 1, updated_at_utc = ?2
         WHERE id = ?3 AND course_id = ?4",
        params![new_total, &now, &input.session_id, &input.course_id],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "DELETE FROM coursera_active_timer WHERE singleton_id = 1 AND session_id = ?1",
        params![&input.session_id],
    )
    .map_err(|e| e.to_string())?;

    apply_elapsed_delta_tx(
        &tx,
        &input.session_id,
        row.plan_block_id.as_deref(),
        row.active_allocation_id.as_deref(),
        delta,
        new_total,
        &now,
    )?;

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn finish_coursera_session(
    store: &LearningStore,
    input: TimerSessionCheckpointInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let checkpoint_id = sanitize_checkpoint_id(&input.checkpoint_id)?;
    let requested_elapsed = input.cumulative_elapsed_seconds.max(0).min(86_400);

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if checkpoint_exists_tx(&tx, &input.session_id, &checkpoint_id)? {
        drop(tx);
        return assemble_course_aggregate(&conn, &input.course_id);
    }

    let row = load_session_row_tx(&tx, &input.course_id, &input.session_id)?;
    if let Some(expected) = input.expected_version {
        if row.version != expected {
            return Err("Session state changed concurrently before finish.".into());
        }
    }

    let new_total = requested_elapsed.max(row.actual_elapsed_seconds);
    let delta = new_total - row.actual_elapsed_seconds;
    let target_seconds = row.duration_minutes.max(1) * 60;
    let target_achieved = new_total >= target_seconds;
    let terminal_status = if target_achieved { "completed" } else { "partial" };
    let target_outcome = if target_achieved { "achieved" } else { "partial" };

    if !is_valid_session_transition(&row.status, terminal_status) {
        return Err(format!("Cannot finish a study session in status '{}'.", row.status));
    }

    tx.execute(
        "INSERT INTO coursera_timer_checkpoints (checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc)
         VALUES (?1, ?2, ?3, ?4, ?5, 'finish', ?6)",
        params![&checkpoint_id, &input.session_id, &input.course_id, new_total, delta, &now],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "UPDATE external_course_sessions
         SET status = ?1,
             target_achieved = ?2,
             target_outcome = ?3,
             actual_elapsed_seconds = ?4,
             started_at_utc = COALESCE(started_at_utc, ?5),
             last_checkpoint_at_utc = ?5,
             finished_at_utc = ?5,
             version = version + 1,
             updated_at_utc = ?5
         WHERE id = ?6 AND course_id = ?7",
        params![
            terminal_status,
            if target_achieved { 1i64 } else { 0i64 },
            target_outcome,
            new_total,
            &now,
            &input.session_id,
            &input.course_id,
        ],
    )
    .map_err(|e| e.to_string())?;

    if let Some(ref pb_id) = row.plan_block_id {
        tx.execute(
            "UPDATE plan_blocks SET completed = 1, actual_elapsed_sec = MAX(actual_elapsed_sec, ?1) WHERE id = ?2",
            params![new_total, pb_id],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.execute(
        "DELETE FROM coursera_active_timer WHERE singleton_id = 1 AND session_id = ?1",
        params![&input.session_id],
    )
    .map_err(|e| e.to_string())?;

    apply_elapsed_delta_tx(
        &tx,
        &input.session_id,
        row.plan_block_id.as_deref(),
        row.active_allocation_id.as_deref(),
        delta,
        new_total,
        &now,
    )?;

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn switch_coursera_active_lesson_with_elapsed(
    store: &LearningStore,
    input: SwitchCourseraActiveLessonInput,
    authoritative_elapsed_opt: Option<i64>,
) -> Result<CourseraCourseAggregateDto, String> {
    let checkpoint_id = sanitize_checkpoint_id(&input.checkpoint_id)?;
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    if checkpoint_exists_tx(&tx, &input.session_id, &checkpoint_id)? {
        drop(tx);
        return assemble_course_aggregate(&conn, &input.course_id);
    }

    let row = load_session_row_tx(&tx, &input.course_id, &input.session_id)?;
    if let Some(expected) = input.expected_version {
        if row.version != expected {
            return Err("Session state changed concurrently during lesson switch.".into());
        }
    }
    if !matches!(row.status.as_str(), "scheduled" | "running" | "paused" | "interrupted") {
        return Err(format!("Cannot switch lesson in session status '{}'.", row.status));
    }

    let target_alloc: Option<(String, String)> = tx
        .query_row(
            "SELECT id, lesson_id FROM coursera_session_allocations
             WHERE session_id = ?1 AND lesson_id = ?2
             ORDER BY sequence_index ASC LIMIT 1",
            params![&input.session_id, &input.lesson_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((new_alloc_id, new_lesson_id)) = target_alloc else {
        return Err("Selected lesson is not allocated to this study session.".into());
    };

    let requested = authoritative_elapsed_opt
        .or(input.cumulative_elapsed_seconds)
        .unwrap_or(row.actual_elapsed_seconds)
        .max(0)
        .min(86_400);
    let new_total = requested.max(row.actual_elapsed_seconds);
    let delta = new_total - row.actual_elapsed_seconds;

    // Finalize all pending elapsed seconds onto the OUTGOING allocation before switching!
    apply_elapsed_delta_tx(
        &tx,
        &input.session_id,
        row.plan_block_id.as_deref(),
        row.active_allocation_id.as_deref(),
        delta,
        new_total,
        &now,
    )?;

    tx.execute(
        "INSERT INTO coursera_timer_checkpoints (checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc)
         VALUES (?1, ?2, ?3, ?4, ?5, 'switch', ?6)",
        params![&checkpoint_id, &input.session_id, &input.course_id, new_total, delta, &now],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "UPDATE external_course_sessions
         SET active_allocation_id = ?1,
             active_lesson_id = ?2,
             actual_elapsed_seconds = ?3,
             last_checkpoint_at_utc = ?4,
             version = version + 1,
             updated_at_utc = ?4
         WHERE id = ?5 AND course_id = ?6",
        params![&new_alloc_id, &new_lesson_id, new_total, &now, &input.session_id, &input.course_id],
    )
    .map_err(|e| e.to_string())?;

    if row.status == "running" {
        tx.execute(
            "UPDATE coursera_active_timer
             SET base_elapsed_seconds = ?1,
                 active_allocation_id = ?2,
                 active_lesson_id = ?3,
                 last_switch_elapsed_seconds = ?1,
                 last_checkpoint_at_utc = ?4
             WHERE singleton_id = 1 AND session_id = ?5",
            params![new_total, &new_alloc_id, &new_lesson_id, &now, &input.session_id],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn extend_coursera_lesson_estimate(
    store: &LearningStore,
    course_id: &str,
    lesson_id: &str,
    additional_minutes: i64,
) -> Result<CourseraCourseAggregateDto, String> {
    if additional_minutes < 5 || additional_minutes > 600 {
        return Err("Additional study allocation must be between 5 and 600 minutes.".into());
    }
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn = store.open_conn()?;
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE external_course_lessons
             SET estimated_minutes = COALESCE(estimated_minutes, CAST((logged_study_seconds + 59) / 60 AS INTEGER)) + ?1,
                 updated_at_utc = ?2
             WHERE id = ?3 AND course_id = ?4",
            params![additional_minutes, &now, lesson_id, course_id],
        )
        .map_err(|e| e.to_string())?;
    if updated == 0 {
        return Err("Lesson not found.".into());
    }
    assemble_course_aggregate(&conn, course_id)
}

pub fn recover_interrupted_coursera_sessions(
    store: &LearningStore,
) -> Result<CourseraRecoveryOutcomeDto, String> {
    recover_interrupted_coursera_sessions_for_owner(store, None, true)
}

pub fn recover_interrupted_coursera_sessions_for_owner(
    store: &LearningStore,
    active_owner_instance_id: Option<&str>,
    startup_force: bool,
) -> Result<CourseraRecoveryOutcomeDto, String> {
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now_sec = current_epoch_sec();
    let now = unix_to_utc_iso(now_sec);
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let running_rows: Vec<(String, Option<String>)> = {
        let mut s = tx
            .prepare(
                "SELECT s.id, t.owner_instance_id
                 FROM external_course_sessions s
                 LEFT JOIN coursera_active_timer t ON t.session_id = s.id AND t.singleton_id = 1
                 WHERE s.status = 'running'",
            )
            .map_err(|e| e.to_string())?;
        let rows = s
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };

    let mut recovered_session_ids = Vec::new();
    for (sid, row_owner) in running_rows {
        let owned_by_current_process = match (active_owner_instance_id, row_owner.as_deref()) {
            (Some(cur), Some(owner)) => cur == owner,
            _ => false,
        };
        if !startup_force && owned_by_current_process {
            // Never mark a genuinely active session owned by this live process as interrupted during UI refresh.
            continue;
        }
        tx.execute(
            "UPDATE external_course_sessions
             SET status = 'interrupted', version = version + 1, updated_at_utc = ?1
             WHERE id = ?2",
            params![&now, &sid],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM coursera_active_timer WHERE singleton_id = 1 AND session_id = ?1",
            params![&sid],
        )
        .map_err(|e| e.to_string())?;
        recovered_session_ids.push(sid);
    }

    if startup_force {
        tx.execute("DELETE FROM coursera_active_timer WHERE singleton_id = 1", [])
            .map_err(|e| e.to_string())?;
    }

    let missed_count = tx
        .execute(
            "UPDATE external_course_sessions
             SET status = 'missed', version = version + 1, updated_at_utc = ?1
             WHERE status = 'scheduled'
               AND actual_elapsed_seconds = 0
               AND finished_at_utc IS NULL
               AND scheduled_end_sec < ?2",
            params![&now, now_sec],
        )
        .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(CourseraRecoveryOutcomeDto {
        recovered_count: recovered_session_ids.len(),
        recovered_session_ids,
        missed_reconciled_count: missed_count,
    })
}

pub fn set_coursera_course_access(
    store: &LearningStore,
    input: SetCourseraCourseAccessInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let access_status = input.access_status.trim().to_ascii_lowercase();
    if !VALID_ACCESS_STATES.contains(&access_status.as_str()) {
        return Err("Unsupported Coursera access status.".into());
    }
    let clean_label = sanitize_account_label(input.account_label)?;
    let profile_id = clean_opt_text(input.browser_profile_id, 64).unwrap_or_else(|| "coursera_default".to_string());
    let auth_method = match input.auth_method {
        Some(ref m) => {
            let norm = m.trim().to_ascii_lowercase();
            if !VALID_AUTH_METHODS.contains(&norm.as_str()) {
                return Err("Unsupported authentication method.".into());
            }
            Some(norm)
        }
        None => None,
    };
    let last_error = clean_opt_text(input.last_error, 240);

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let is_confirmed = matches!(access_status.as_str(), "user_confirmed" | "provider_verified");
    let clears_confirmation = matches!(
        access_status.as_str(),
        "unknown" | "sign_in_required" | "expired" | "unavailable"
    );
    let confirmed_at = if is_confirmed { Some(now.clone()) } else { None };

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let course_exists: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM external_courses WHERE id = ?1",
            params![&input.course_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if course_exists == 0 {
        return Err("Coursera course not found.".into());
    }

    let profile_auth_state = match access_status.as_str() {
        "user_confirmed" | "provider_verified" | "access_check_required" => "authenticated",
        "signing_in" => "signing_in",
        "sign_in_required" => "sign_in_required",
        "expired" => "expired",
        "external_browser_required" => "external_browser_required",
        "connection_error" => "connection_error",
        _ => "unknown",
    };

    tx.execute(
        "INSERT INTO coursera_browser_profiles (
            profile_id, account_label, auth_state, last_auth_check_utc, updated_at_utc
         ) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(profile_id) DO UPDATE SET
            account_label = COALESCE(excluded.account_label, coursera_browser_profiles.account_label),
            auth_state = excluded.auth_state,
            last_auth_check_utc = excluded.last_auth_check_utc,
            updated_at_utc = excluded.updated_at_utc",
        params![&profile_id, &clean_label, profile_auth_state, &now, &now],
    )
    .map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO coursera_course_access (
            course_id, access_status, browser_profile_id, account_label, auth_method, last_error,
            confirmed_at_utc, expires_at_utc, updated_at_utc
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)
         ON CONFLICT(course_id) DO UPDATE SET
            access_status = excluded.access_status,
            browser_profile_id = excluded.browser_profile_id,
            account_label = CASE WHEN ?9 THEN excluded.account_label ELSE COALESCE(excluded.account_label, coursera_course_access.account_label) END,
            auth_method = COALESCE(excluded.auth_method, coursera_course_access.auth_method),
            last_error = excluded.last_error,
            confirmed_at_utc = CASE WHEN ?9 THEN NULL ELSE COALESCE(excluded.confirmed_at_utc, coursera_course_access.confirmed_at_utc) END,
            updated_at_utc = excluded.updated_at_utc",
        params![
            &input.course_id,
            &access_status,
            &profile_id,
            &clean_label,
            &auth_method,
            &last_error,
            &confirmed_at,
            &now,
            clears_confirmation,
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    assemble_course_aggregate(&conn, &input.course_id)
}

pub fn switch_coursera_account(
    store: &LearningStore,
    input: SwitchCourseraAccountInput,
) -> Result<usize, String> {
    let profile_id = clean_opt_text(input.browser_profile_id, 64).unwrap_or_else(|| "coursera_default".to_string());
    let new_label = sanitize_account_label(input.new_account_label)?;
    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let mut conn = store.open_conn()?;
    let now = now_utc_iso();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO coursera_browser_profiles (
            profile_id, account_label, auth_state, last_auth_check_utc, updated_at_utc
         ) VALUES (?1, ?2, 'sign_in_required', ?3, ?3)
         ON CONFLICT(profile_id) DO UPDATE SET
            account_label = excluded.account_label,
            auth_state = 'sign_in_required',
            last_auth_check_utc = excluded.last_auth_check_utc,
            updated_at_utc = excluded.updated_at_utc",
        params![&profile_id, &new_label, &now],
    )
    .map_err(|e| e.to_string())?;

    let invalidated = tx
        .execute(
            "UPDATE coursera_course_access
             SET access_status = 'sign_in_required',
                 account_label = ?1,
                 confirmed_at_utc = NULL,
                 expires_at_utc = NULL,
                 last_error = NULL,
                 updated_at_utc = ?2
             WHERE browser_profile_id = ?3
               AND access_status IN ('user_confirmed', 'provider_verified', 'access_check_required', 'signing_in', 'external_browser_required')",
            params![&new_label, &now, &profile_id],
        )
        .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(invalidated)
}

pub fn update_coursera_lesson_url(
    store: &LearningStore,
    input: UpdateCourseraLessonUrlInput,
) -> Result<CourseraCourseAggregateDto, String> {
    let ver = input.url_verification_status.trim().to_ascii_lowercase();
    if !VALID_URL_VERIFICATION_STATES.contains(&ver.as_str()) {
        return Err("Unsupported lesson URL verification status.".into());
    }

    let _guard = store.lock.lock().map_err(|_| "Storage lock poisoned")?;
    let conn = store.open_conn()?;
    let expected_course_key: String = conn
        .query_row(
            "SELECT normalized_course_key FROM external_courses WHERE id = ?1",
            params![&input.course_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Coursera course not found.".to_string())?;

    let require_item_path = matches!(ver.as_str(), "user_confirmed" | "provider_verified");
    let normalized_url = match input.external_url {
        Some(ref raw) if !raw.trim().is_empty() => {
            Some(validate_lesson_url_for_course(raw, &expected_course_key, require_item_path)?)
        }
        _ => None,
    };
    let effective_ver = if normalized_url.is_none() { "missing".to_string() } else { ver };

    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE external_course_lessons
             SET external_url = ?1, url_verification_status = ?2, updated_at_utc = ?3
             WHERE id = ?4 AND course_id = ?5",
            params![&normalized_url, &effective_ver, &now, &input.lesson_id, &input.course_id],
        )
        .map_err(|e| e.to_string())?;
    if updated == 0 {
        return Err("Lesson not found.".into());
    }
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
                original_url: None,
                title: "DLAI Agentic AI".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: None,
                daily_minutes: None,
                preferred_time_local: None,
                selected_weekdays: None,
                start_date_local: None,
                deadline_date_local: None,
                timezone_id: None,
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
                source_type: None,
                snapshot_version: None,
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
                source_type: None,
                snapshot_version: None,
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
                source_type: None,
                snapshot_version: None,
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
                original_url: None,
                title: "Machine Learning Specialization".into(),
                instructor: Some("Andrew Ng".into()),
                description: Some("Supervised & unsupervised ML foundations.".into()),
                estimated_total_minutes: Some(120),
                daily_minutes: Some(45),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 3, 5]),
                start_date_local: Some("2026-12-21".into()),
                deadline_date_local: Some("2027-01-15".into()),
                timezone_id: None,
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
                original_url: None,
                title: "Dup ML".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: None,
                daily_minutes: None,
                preferred_time_local: None,
                selected_weekdays: None,
                start_date_local: None,
                deadline_date_local: None,
                timezone_id: None,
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
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![l2_id.clone()],
                    lesson_titles: vec!["Cost Function Lab".into()],
                    allocations: None,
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
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![
                    SaveCourseraScheduleBlockInput {
                        session_number: 1,
                        lesson_ids: vec![l2_id.clone()],
                        lesson_titles: vec!["Cost Function Lab".into()],
                        allocations: None,
                        start_sec: slot1_start,
                        end_sec: slot1_start + 1800,
                        scheduled_date_local: "2026-12-21".into(),
                        duration_minutes: 30,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 2,
                        lesson_ids: vec![l3_id.clone()],
                        lesson_titles: vec!["Logistic Regression".into()],
                        allocations: None,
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
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![l3_id],
                    lesson_titles: vec!["Logistic Regression".into()],
                    allocations: None,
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
                original_url: None,
                title: "Agentic AI".into(),
                instructor: Some("Andrew Ng".into()),
                description: None,
                estimated_total_minutes: Some(180),
                daily_minutes: Some(60),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 2, 3]),
                start_date_local: Some("2026-12-15".into()),
                deadline_date_local: None,
                timezone_id: None,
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
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![
                    SaveCourseraScheduleBlockInput {
                        session_number: 1,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["M2 Graded Lab · Part 1".into()],
                        allocations: None,
                        start_sec: first_start,
                        end_sec: first_start + 3_600,
                        scheduled_date_local: "2026-12-15".into(),
                        duration_minutes: 60,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 2,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["M2 Graded Lab · Part 2".into()],
                        allocations: None,
                        start_sec: second_start,
                        end_sec: second_start + 3_600,
                        scheduled_date_local: "2026-12-16".into(),
                        duration_minutes: 60,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 3,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["M2 Graded Lab · Part 3".into()],
                        allocations: None,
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
        assert_eq!(completed.sessions[1].status, "cancelled");
        assert_eq!(completed.sessions[2].status, "cancelled");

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
                original_url: None,
                title: "Agentic AI".into(),
                instructor: Some("Andrew Ng".into()),
                description: None,
                estimated_total_minutes: Some(30),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![3]),
                start_date_local: Some("2026-12-16".into()),
                deadline_date_local: None,
                timezone_id: None,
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
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![lesson_id],
                    lesson_titles: vec!["Welcome!".into()],
                    allocations: None,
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

    #[test]
    fn migration_v11_to_v12_preserves_existing_records_and_allocations() {
        use crate::migrations::MIGRATIONS;
        use crate::vault_key::ensure_database_key;
        let dir = temp_vault_dir("mig_v11_v12");
        let bootstrap = LearningStore::new(&dir);
        let db_path = bootstrap.db_path.clone();
        let vault_dir = bootstrap.vault_dir.clone();
        drop(bootstrap);
        let key = ensure_database_key(&vault_dir, &db_path).unwrap();

        // Build a real pre-v12 (version 11) database and seed existing Coursera + Plan records.
        {
            let conn = Connection::open(&db_path).unwrap();
            let pragma_key = format!("PRAGMA key = \"{}\";", key.as_sqlcipher_pragma_hex());
            conn.execute_batch(&pragma_key).unwrap();
            conn.execute_batch("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at_utc TEXT NOT NULL);").unwrap();
            for m in MIGRATIONS.iter().filter(|m| m.version <= 11) {
                conn.execute_batch(m.sql).unwrap();
                conn.execute(
                    "INSERT INTO schema_migrations (version, name, applied_at_utc) VALUES (?1, ?2, '2026-12-15T00:00:00Z')",
                    params![m.version, m.name],
                ).unwrap();
            }
            let cur: i64 = conn.query_row("SELECT COALESCE(MAX(version), 0) FROM schema_migrations", [], |r| r.get(0)).unwrap();
            assert_eq!(cur, 11);

            conn.execute(
                "INSERT INTO external_courses (
                    id, platform, canonical_url, entry_url, normalized_course_key, title, instructor,
                    description, estimated_total_minutes, status, daily_minutes, preferred_time_local,
                    selected_weekdays_json, start_date_local, deadline_date_local, created_at_utc, updated_at_utc
                 ) VALUES (
                    'extc_legacy', 'coursera', 'https://www.coursera.org/learn/dlai-agentic-ai',
                    'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai',
                    'coursera:/learn/dlai-agentic-ai', 'Agentic AI', 'Andrew Ng', NULL, 120, 'active',
                    30, '19:00', '[1,3,5]', '2026-12-15', NULL, '2026-12-15T10:00:00Z', '2026-12-15T10:00:00Z'
                 )",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_modules (id, course_id, order_index, title, created_at_utc, updated_at_utc)
                 VALUES ('extm_legacy', 'extc_legacy', 0, 'Module 1', '2026-12-15T10:00:00Z', '2026-12-15T10:00:00Z')",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_lessons (
                    id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                    external_url, progress_status, completed_at_utc, actual_study_minutes, created_at_utc, updated_at_utc
                 ) VALUES (
                    'extl_1', 'extc_legacy', 'extm_legacy', 0, 'What is Agentic AI?', 'video', 12,
                    'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai',
                    'completed', '2026-12-15T12:00:00Z', 12, '2026-12-15T10:00:00Z', '2026-12-15T12:00:00Z'
                 )",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_lessons (
                    id, course_id, module_id, order_index, title, lesson_type, estimated_minutes,
                    external_url, progress_status, completed_at_utc, actual_study_minutes, created_at_utc, updated_at_utc
                 ) VALUES (
                    'extl_2', 'extc_legacy', 'extm_legacy', 1, 'Reflection Pattern', 'assignment', 60,
                    NULL, 'not_started', NULL, NULL, '2026-12-15T10:00:00Z', '2026-12-15T10:00:00Z'
                 )",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO plan_blocks (id, title, category, start_sec, end_sec, completed, series_id, actual_elapsed_sec)
                 VALUES ('pb_1', 'Agentic AI · S1', 'Learning', 1797400000, 1797401800, 1, 'coursera:extc_legacy', 1800)",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO plan_blocks (id, title, category, start_sec, end_sec, completed, series_id, actual_elapsed_sec)
                 VALUES ('pb_2', 'Agentic AI · S2', 'Learning', 1797486400, 1797488200, 0, 'coursera:extc_legacy', 0)",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_sessions (
                    id, course_id, plan_block_id, session_number, lesson_ids_json, lesson_titles_json,
                    scheduled_start_sec, scheduled_end_sec, scheduled_date_local, duration_minutes, status,
                    created_at_utc, updated_at_utc
                 ) VALUES (
                    'exts_1', 'extc_legacy', 'pb_1', 1, '[\"extl_1\"]', '[\"What is Agentic AI?\"]',
                    1797400000, 1797401800, '2026-12-15', 30, 'completed', '2026-12-15T10:00:00Z', '2026-12-15T12:00:00Z'
                 )",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_sessions (
                    id, course_id, plan_block_id, session_number, lesson_ids_json, lesson_titles_json,
                    scheduled_start_sec, scheduled_end_sec, scheduled_date_local, duration_minutes, status,
                    created_at_utc, updated_at_utc
                 ) VALUES (
                    'exts_2', 'extc_legacy', 'pb_2', 2, '[\"extl_2\"]', '[\"Reflection Pattern\"]',
                    1797486400, 1797488200, '2026-12-16', 30, 'scheduled', '2026-12-15T10:00:00Z', '2026-12-15T10:00:00Z'
                 )",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_sessions (
                    id, course_id, plan_block_id, session_number, lesson_ids_json, lesson_titles_json,
                    scheduled_start_sec, scheduled_end_sec, scheduled_date_local, duration_minutes, status,
                    created_at_utc, updated_at_utc
                 ) VALUES (
                    'exts_3', 'extc_legacy', NULL, 3, '[\"extl_2\"]', '[\"Reflection Pattern\"]',
                    1797572800, 1797574600, '2026-12-17', 30, 'skipped', '2026-12-15T10:00:00Z', '2026-12-15T10:00:00Z'
                 )",
                [],
            ).unwrap();
        }

        // Open with LearningStore to trigger transactional v12 migration + backup
        let store = LearningStore::new(&dir);
        let migrated = get_coursera_course(&store, "extc_legacy").unwrap();
        assert_eq!(migrated.original_user_url.as_deref(), Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai"));
        assert_eq!(migrated.access_status, "unknown");
        assert_eq!(migrated.modules[0].lessons[0].logged_study_seconds, 720);
        assert_eq!(migrated.modules[0].lessons[0].url_verification_status, "unverified");
        assert_eq!(migrated.modules[0].lessons[1].url_verification_status, "missing");

        assert_eq!(migrated.sessions.len(), 3);
        assert_eq!(migrated.sessions[0].status, "completed");
        assert!(migrated.sessions[0].target_achieved);
        assert_eq!(migrated.sessions[0].actual_elapsed_seconds, 1800);
        assert!(migrated.sessions[0].finished_at_utc.is_some());
        assert_eq!(migrated.sessions[0].allocations.len(), 1);
        assert_eq!(migrated.sessions[0].allocations[0].lesson_id, "extl_1");
        assert_eq!(migrated.sessions[1].status, "scheduled");
        assert_eq!(migrated.sessions[2].status, "cancelled");

        let backups: Vec<_> = std::fs::read_dir(dir.join("backups")).unwrap().collect();
        assert!(!backups.is_empty(), "pre-v12 backup must be created before applying 0012");
        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn session_lifecycle_transitions_and_early_finish_partial_semantics() {
        let dir = temp_vault_dir("lifecycle_partial");
        let store = LearningStore::new(&dir);
        let created = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai".into(),
                original_url: None,
                title: "Agentic AI".into(),
                instructor: Some("Andrew Ng".into()),
                description: None,
                estimated_total_minutes: Some(60),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 2, 3]),
                start_date_local: Some("2026-12-21".into()),
                deadline_date_local: None,
                timezone_id: Some("Asia/Karachi".into()),
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "Module 1".into(),
                    lessons: vec![InitialCourseraLessonInput {
                        title: "What is Agentic AI?".into(),
                        lesson_type: "video".into(),
                        estimated_minutes: Some(60),
                        external_url: Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai".into()),
                    }],
                }]),
            },
        ).unwrap();
        assert_eq!(created.original_user_url.as_deref(), Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai"));
        assert_eq!(created.timezone_id, "Asia/Karachi");

        let lesson_id = created.modules[0].lessons[0].id.clone();
        let t0 = current_epoch_sec() + 3_600;
        let scheduled = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 30,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1, 2, 3],
                start_date_local: "2026-12-21".into(),
                deadline_date_local: None,
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![
                    SaveCourseraScheduleBlockInput {
                        session_number: 1,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["What is Agentic AI? · Part 1".into()],
                        allocations: None,
                        start_sec: t0,
                        end_sec: t0 + 1800,
                        scheduled_date_local: "2026-12-21".into(),
                        duration_minutes: 30,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 2,
                        lesson_ids: vec![lesson_id.clone()],
                        lesson_titles: vec!["What is Agentic AI? · Part 2".into()],
                        allocations: None,
                        start_sec: t0 + 86_400,
                        end_sec: t0 + 86_400 + 1800,
                        scheduled_date_local: "2026-12-22".into(),
                        duration_minutes: 30,
                    },
                ],
            },
        ).unwrap();

        let s1_id = scheduled.sessions[0].id.clone();
        let s2_id = scheduled.sessions[1].id.clone();

        // Invalid direct transition scheduled -> finished or scheduled -> paused rejected
        assert!(finish_coursera_session(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            cumulative_elapsed_seconds: 100,
            checkpoint_id: "chk_invalid_finish".into(),
            expected_version: None,
        }).is_err());
        assert!(pause_coursera_session(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            cumulative_elapsed_seconds: 0,
            checkpoint_id: "chk_invalid_pause".into(),
            expected_version: None,
        }).is_err());

        // Start session 1
        let started = start_coursera_session(&store, StartCourseraSessionInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            initial_lesson_id: None,
            checkpoint_id: Some("chk_start_1".into()),
            expected_version: Some(1),
        }).unwrap();
        assert_eq!(started.sessions[0].status, "running");
        assert!(started.sessions[0].started_at_utc.is_some());

        // Starting another session while session 1 is running fails
        assert!(start_coursera_session(&store, StartCourseraSessionInput {
            course_id: created.id.clone(),
            session_id: s2_id.clone(),
            initial_lesson_id: None,
            checkpoint_id: Some("chk_start_s2_conflict".into()),
            expected_version: None,
        }).is_err());

        // Save checkpoint (and verify idempotency + monotonic clamp)
        let cp1 = save_coursera_timer_checkpoint(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            cumulative_elapsed_seconds: 600,
            checkpoint_id: "chk_tick_600".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(cp1.sessions[0].actual_elapsed_seconds, 600);
        // Replay exact checkpoint_id + smaller value -> must not double count or decrease
        let cp_dup = save_coursera_timer_checkpoint(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            cumulative_elapsed_seconds: 600,
            checkpoint_id: "chk_tick_600".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(cp_dup.sessions[0].actual_elapsed_seconds, 600);
        let cp_smaller = save_coursera_timer_checkpoint(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            cumulative_elapsed_seconds: 200,
            checkpoint_id: "chk_tick_200".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(cp_smaller.sessions[0].actual_elapsed_seconds, 600);

        // Pause -> Resume -> Finish early at 1200s (< 1800s target)
        let paused = pause_coursera_session(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            cumulative_elapsed_seconds: 900,
            checkpoint_id: "chk_pause_900".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(paused.sessions[0].status, "paused");

        let resumed = resume_coursera_session(&store, StartCourseraSessionInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            initial_lesson_id: None,
            checkpoint_id: Some("chk_resume_1".into()),
            expected_version: None,
        }).unwrap();
        assert_eq!(resumed.sessions[0].status, "running");

        let finished_early = finish_coursera_session(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            cumulative_elapsed_seconds: 1200,
            checkpoint_id: "chk_finish_1200".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(finished_early.sessions[0].status, "partial");
        assert!(!finished_early.sessions[0].target_achieved);
        assert!(finished_early.sessions[0].finished_at_utc.is_some());
        assert_eq!(finished_early.sessions[0].actual_elapsed_seconds, 1200);
        // Lesson MUST NOT be marked completed automatically when session finishes!
        assert_eq!(finished_early.modules[0].lessons[0].progress_status, "not_started");
        assert_eq!(finished_early.modules[0].lessons[0].logged_study_seconds, 1200);
        assert_eq!(finished_early.tracked_study_seconds_total, 1200);

        // Plan block should reflect completion + elapsed time without returning to active queue
        let win = list_window(&store, t0 - 100, t0 + 100_000).unwrap();
        let pb1 = win.iter().find(|p| p.external_session_id.as_deref() == Some(s1_id.as_str())).unwrap();
        assert!(pb1.completed);
        assert_eq!(pb1.actual_elapsed_sec, 1200);
        assert_eq!(pb1.coursera_session_status.as_deref(), Some("partial"));
        assert_eq!(pb1.coursera_target_achieved, Some(false));

        // Explicitly finished partial session cannot be restarted
        assert!(start_coursera_session(&store, StartCourseraSessionInput {
            course_id: created.id.clone(),
            session_id: s1_id.clone(),
            initial_lesson_id: None,
            checkpoint_id: Some("chk_reopen_fail".into()),
            expected_version: None,
        }).is_err());

        // Now Session 2 can start and reach full 30m target -> status = "completed"
        start_coursera_session(&store, StartCourseraSessionInput {
            course_id: created.id.clone(),
            session_id: s2_id.clone(),
            initial_lesson_id: None,
            checkpoint_id: Some("chk_s2_start".into()),
            expected_version: None,
        }).unwrap();
        let finished_full = finish_coursera_session(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s2_id.clone(),
            cumulative_elapsed_seconds: 1800,
            checkpoint_id: "chk_s2_finish".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(finished_full.sessions[1].status, "completed");
        assert!(finished_full.sessions[1].target_achieved);
        // Zero XP events for self-reported external study
        let conn = store.open_conn().unwrap();
        let xp_rows: i64 = conn.query_row("SELECT COUNT(*) FROM progression_outbox", [], |r| r.get(0)).unwrap();
        assert_eq!(xp_rows, 0);
        drop(conn);
        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn regeneration_preserves_partial_paused_and_tracked_history() {
        let dir = temp_vault_dir("regen_history");
        let store = LearningStore::new(&dir);
        let created = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai".into(),
                original_url: None,
                title: "Agentic AI".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: Some(180),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 2, 3, 4, 5, 6]),
                start_date_local: Some("2026-12-21".into()),
                deadline_date_local: None,
                timezone_id: None,
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "Module 1".into(),
                    lessons: vec![InitialCourseraLessonInput {
                        title: "M2 Graded Lab".into(),
                        lesson_type: "assignment".into(),
                        estimated_minutes: Some(180),
                        external_url: None,
                    }],
                }]),
            },
        ).unwrap();
        let lesson_id = created.modules[0].lessons[0].id.clone();
        let t0 = current_epoch_sec() + 7_200;

        // 180m assignment allocated across 6 independent 30m sessions referencing ONE lesson
        let initial_blocks: Vec<SaveCourseraScheduleBlockInput> = (0..6)
            .map(|i| SaveCourseraScheduleBlockInput {
                session_number: i + 1,
                lesson_ids: vec![lesson_id.clone()],
                lesson_titles: vec![format!("M2 Graded Lab · Part {}", i + 1)],
                allocations: Some(vec![SaveCourseraAllocationInput {
                    lesson_id: lesson_id.clone(),
                    allocated_minutes: 30,
                    part_number: Some(i + 1),
                }]),
                start_sec: t0 + i * 86_400,
                end_sec: t0 + i * 86_400 + 1800,
                scheduled_date_local: format!("2026-12-{:02}", 21 + i),
                duration_minutes: 30,
            })
            .collect();

        let sched = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 30,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1, 2, 3, 4, 5, 6],
                start_date_local: "2026-12-21".into(),
                deadline_date_local: None,
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: initial_blocks,
            },
        ).unwrap();
        assert_eq!(sched.total_lessons_count, 1, "one original lesson across six sessions");
        assert_eq!(sched.sessions.len(), 6);

        // Session 1 becomes partial (900s), Session 2 becomes paused (450s)
        let s1 = sched.sessions[0].id.clone();
        let s2 = sched.sessions[1].id.clone();
        start_coursera_session(&store, StartCourseraSessionInput {
            course_id: created.id.clone(),
            session_id: s1.clone(),
            initial_lesson_id: None,
            checkpoint_id: None,
            expected_version: None,
        }).unwrap();
        finish_coursera_session(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s1.clone(),
            cumulative_elapsed_seconds: 900,
            checkpoint_id: "regen_s1_fin".into(),
            expected_version: None,
        }).unwrap();
        start_coursera_session(&store, StartCourseraSessionInput {
            course_id: created.id.clone(),
            session_id: s2.clone(),
            initial_lesson_id: None,
            checkpoint_id: None,
            expected_version: None,
        }).unwrap();
        pause_coursera_session(&store, TimerSessionCheckpointInput {
            course_id: created.id.clone(),
            session_id: s2.clone(),
            cumulative_elapsed_seconds: 450,
            checkpoint_id: "regen_s2_pause".into(),
            expected_version: None,
        }).unwrap();

        // Regenerate remaining schedule (e.g. changing daily target to 60m)
        let regenerated = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: created.id.clone(),
                daily_minutes: 60,
                preferred_time_local: "20:00".into(),
                selected_weekdays: vec![1, 3, 5],
                start_date_local: "2026-12-23".into(),
                deadline_date_local: None,
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec![lesson_id.clone()],
                    lesson_titles: vec!["M2 Graded Lab · Remaining".into()],
                    allocations: Some(vec![SaveCourseraAllocationInput {
                        lesson_id: lesson_id.clone(),
                        allocated_minutes: 60,
                        part_number: Some(2),
                    }]),
                    start_sec: t0 + 10 * 86_400,
                    end_sec: t0 + 10 * 86_400 + 3600,
                    scheduled_date_local: "2026-12-31".into(),
                    duration_minutes: 60,
                }],
            },
        ).unwrap();

        // Partial S1 and Paused S2 must survive; S3..S6 replaced cleanly by 1 new session
        assert_eq!(regenerated.sessions.len(), 3);
        assert_eq!(regenerated.sessions[0].id, s1);
        assert_eq!(regenerated.sessions[0].status, "partial");
        assert_eq!(regenerated.sessions[0].actual_elapsed_seconds, 900);
        assert_eq!(regenerated.sessions[1].id, s2);
        assert_eq!(regenerated.sessions[1].status, "paused");
        assert_eq!(regenerated.sessions[1].actual_elapsed_seconds, 450);
        assert_eq!(regenerated.sessions[2].status, "scheduled");
        assert_eq!(regenerated.tracked_study_seconds_total, 1350);

        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn crash_recovery_access_isolation_and_secret_rejection() {
        let dir = temp_vault_dir("recovery_access");
        let store = LearningStore::new(&dir);
        let c1 = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai".into(),
                original_url: Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai".into()),
                title: "Agentic AI".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: Some(30),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![3]),
                start_date_local: Some("2026-12-16".into()),
                deadline_date_local: None,
                timezone_id: None,
                initial_modules: Some(vec![InitialCourseraModuleInput {
                    title: "M1".into(),
                    lessons: vec![InitialCourseraLessonInput {
                        title: "L1".into(),
                        lesson_type: "video".into(),
                        estimated_minutes: Some(30),
                        external_url: Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai".into()),
                    }],
                }]),
            },
        ).unwrap();
        let c2 = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/machine-learning".into(),
                original_url: None,
                title: "ML".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: None,
                daily_minutes: None,
                preferred_time_local: None,
                selected_weekdays: None,
                start_date_local: None,
                deadline_date_local: None,
                timezone_id: None,
                initial_modules: None,
            },
        ).unwrap();

        // Course access stays course-scoped and never permits secrets/cookies
        assert!(set_coursera_course_access(&store, SetCourseraCourseAccessInput {
            course_id: c1.id.clone(),
            access_status: "user_confirmed".into(),
            account_label: Some("CAUTH=secretcookie".into()),
            browser_profile_id: None,
            auth_method: None,
            last_error: None,
        }).is_err());

        let c1_acc = set_coursera_course_access(&store, SetCourseraCourseAccessInput {
            course_id: c1.id.clone(),
            access_status: "user_confirmed".into(),
            account_label: Some("Personal Coursera Plus".into()),
            browser_profile_id: None,
            auth_method: Some("email_password".into()),
            last_error: None,
        }).unwrap();
        let c2_fresh = get_coursera_course(&store, &c2.id).unwrap();
        assert_eq!(c1_acc.access_status, "user_confirmed");
        assert_eq!(c1_acc.access_account_label.as_deref(), Some("Personal Coursera Plus"));
        assert_eq!(c2_fresh.access_status, "unknown");

        // Update lesson URL verification status explicitly
        let l1_id = c1.modules[0].lessons[0].id.clone();
        let c1_url = update_coursera_lesson_url(&store, UpdateCourseraLessonUrlInput {
            course_id: c1.id.clone(),
            lesson_id: l1_id.clone(),
            external_url: Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai".into()),
            url_verification_status: "access_dependent".into(),
        }).unwrap();
        assert_eq!(c1_url.modules[0].lessons[0].url_verification_status, "access_dependent");

        // Schedule active session + overdue untouched session, run crash recovery
        let now_sec = current_epoch_sec();
        let scheduled = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: c1.id.clone(),
                daily_minutes: 30,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![3],
                start_date_local: "2026-12-16".into(),
                deadline_date_local: None,
                weekday_minutes: None,
                rest_dates: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![
                    SaveCourseraScheduleBlockInput {
                        session_number: 1,
                        lesson_ids: vec![l1_id.clone()],
                        lesson_titles: vec!["L1 · Past".into()],
                        allocations: None,
                        start_sec: now_sec - 7200,
                        end_sec: now_sec - 5400,
                        scheduled_date_local: "2026-12-15".into(),
                        duration_minutes: 30,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 2,
                        lesson_ids: vec![l1_id],
                        lesson_titles: vec!["L1 · Active".into()],
                        allocations: None,
                        start_sec: now_sec + 3600,
                        end_sec: now_sec + 5400,
                        scheduled_date_local: "2026-12-16".into(),
                        duration_minutes: 30,
                    },
                ],
            },
        ).unwrap();
        let s2_id = scheduled.sessions[1].id.clone();
        start_coursera_session(&store, StartCourseraSessionInput {
            course_id: c1.id.clone(),
            session_id: s2_id.clone(),
            initial_lesson_id: None,
            checkpoint_id: None,
            expected_version: None,
        }).unwrap();
        save_coursera_timer_checkpoint(&store, TimerSessionCheckpointInput {
            course_id: c1.id.clone(),
            session_id: s2_id.clone(),
            cumulative_elapsed_seconds: 420,
            checkpoint_id: "crash_chk_420".into(),
            expected_version: None,
        }).unwrap();

        let rec = recover_interrupted_coursera_sessions(&store).unwrap();
        assert_eq!(rec.recovered_count, 1);
        assert_eq!(rec.recovered_session_ids, vec![s2_id.clone()]);
        assert_eq!(rec.missed_reconciled_count, 1);

        let after_rec = get_coursera_course(&store, &c1.id).unwrap();
        assert_eq!(after_rec.sessions[0].status, "missed");
        assert_eq!(after_rec.sessions[1].status, "interrupted");
        assert_eq!(after_rec.sessions[1].actual_elapsed_seconds, 420);

        // Interrupted session can be resumed cleanly without losing its 420s
        let resumed = resume_coursera_session(&store, StartCourseraSessionInput {
            course_id: c1.id.clone(),
            session_id: s2_id,
            initial_lesson_id: None,
            checkpoint_id: None,
            expected_version: None,
        }).unwrap();
        assert_eq!(resumed.sessions[1].status, "running");
        assert_eq!(resumed.sessions[1].actual_elapsed_seconds, 420);

        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrective_migration_0013_preserves_unverified_historical_targets_and_rejects_out_of_order_regressions() {
        use crate::migrations::MIGRATIONS;
        use crate::vault_key::ensure_database_key;
        let dir = temp_vault_dir("mig_v12_v13");
        let bootstrap = LearningStore::new(&dir);
        let db_path = bootstrap.db_path.clone();
        let vault_dir = bootstrap.vault_dir.clone();
        drop(bootstrap);
        let key = ensure_database_key(&vault_dir, &db_path).unwrap();

        // Build a v12 database where an old completed session had target_achieved = 1 with 0 elapsed evidence.
        {
            let conn = Connection::open(&db_path).unwrap();
            let pragma_key = format!("PRAGMA key = \"{}\";", key.as_sqlcipher_pragma_hex());
            conn.execute_batch(&pragma_key).unwrap();
            conn.execute_batch("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at_utc TEXT NOT NULL);").unwrap();
            for m in MIGRATIONS.iter().filter(|m| m.version <= 12) {
                conn.execute_batch(m.sql).unwrap();
                conn.execute(
                    "INSERT INTO schema_migrations (version, name, applied_at_utc) VALUES (?1, ?2, '2026-12-16T00:00:00Z')",
                    params![m.version, m.name],
                ).unwrap();
            }
            conn.execute(
                "INSERT INTO external_courses (
                    id, platform, canonical_url, original_user_url, entry_url, normalized_course_key,
                    title, status, daily_minutes, preferred_time_local, selected_weekdays_json,
                    start_date_local, timezone_id, created_at_utc, updated_at_utc
                 ) VALUES (
                    'extc_v12', 'coursera', 'https://www.coursera.org/learn/dlai-agentic-ai',
                    'https://www.coursera.org/learn/dlai-agentic-ai', NULL, 'coursera:/learn/dlai-agentic-ai',
                    'Agentic AI', 'active', 30, '19:00', '[1,3,5]', '2026-12-15', 'Asia/Karachi',
                    '2026-12-16T00:00:00Z', '2026-12-16T00:00:00Z'
                 )",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_modules (id, course_id, order_index, title, created_at_utc, updated_at_utc)
                 VALUES ('extm_v12', 'extc_v12', 0, 'M1', '2026-12-16T00:00:00Z', '2026-12-16T00:00:00Z')",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_lessons (id, course_id, module_id, order_index, title, lesson_type, estimated_minutes, progress_status, url_verification_status, logged_study_seconds, created_at_utc, updated_at_utc)
                 VALUES ('extl_v12', 'extc_v12', 'extm_v12', 0, 'L1', 'video', 30, 'completed', 'missing', 0, '2026-12-16T00:00:00Z', '2026-12-16T00:00:00Z')",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_sessions (
                    id, course_id, plan_block_id, session_number, lesson_ids_json, lesson_titles_json,
                    scheduled_start_sec, scheduled_end_sec, scheduled_date_local, timezone_id, duration_minutes,
                    actual_elapsed_seconds, status, target_achieved, version, created_at_utc, updated_at_utc
                 ) VALUES (
                    'exts_hist_unverified', 'extc_v12', NULL, 1, '[\"extl_v12\"]', '[\"L1\"]',
                    1797400000, 1797401800, '2026-12-15', 'Asia/Karachi', 30, 0, 'completed', 1, 1,
                    '2026-12-16T00:00:00Z', '2026-12-16T00:00:00Z'
                 )",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO external_course_sessions (
                    id, course_id, plan_block_id, session_number, lesson_ids_json, lesson_titles_json,
                    scheduled_start_sec, scheduled_end_sec, scheduled_date_local, timezone_id, duration_minutes,
                    actual_elapsed_seconds, status, target_achieved, version, created_at_utc, updated_at_utc
                 ) VALUES (
                    'exts_hist_verified', 'extc_v12', NULL, 2, '[\"extl_v12\"]', '[\"L1\"]',
                    1797486400, 1797488200, '2026-12-16', 'Asia/Karachi', 30, 1800, 'completed', 1, 1,
                    '2026-12-16T00:00:00Z', '2026-12-16T00:00:00Z'
                 )",
                [],
            ).unwrap();
        }

        // Apply v13 corrective migration automatically via LearningStore
        let store = LearningStore::new(&dir);
        let migrated = get_coursera_course(&store, "extc_v12").unwrap();
        assert_eq!(migrated.sessions[0].target_outcome, "unverified_historical");
        assert!(!migrated.sessions[0].target_achieved, "Uncertain 0s history must not assert target_achieved=true");
        assert_eq!(migrated.sessions[1].target_outcome, "achieved");
        assert!(migrated.sessions[1].target_achieved);

        // Out-of-order checkpoint test + DB transaction failure rollback on conflict
        let now_s = current_epoch_sec() + 10_000;
        let sched = confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: "extc_v12".into(),
                daily_minutes: 30,
                weekday_minutes: None,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1, 3, 5],
                rest_dates: Some(vec!["2026-12-25".into()]),
                start_date_local: "2026-12-18".into(),
                deadline_date_local: None,
                timezone_id: Some("Asia/Karachi".into()),
                allow_lesson_splitting: Some(true),
                sessions: vec![SaveCourseraScheduleBlockInput {
                    session_number: 1,
                    lesson_ids: vec!["extl_v12".into()],
                    lesson_titles: vec!["L1".into()],
                    allocations: None,
                    start_sec: now_s,
                    end_sec: now_s + 1800,
                    scheduled_date_local: "2026-12-18".into(),
                    duration_minutes: 30,
                }],
            },
        ).unwrap();
        let new_sid = sched.sessions[2].id.clone();
        start_coursera_session(&store, StartCourseraSessionInput {
            course_id: "extc_v12".into(),
            session_id: new_sid.clone(),
            initial_lesson_id: None,
            checkpoint_id: None,
            expected_version: None,
        }).unwrap();
        // Out of order: t=180 arrives BEFORE t=120!
        let c180 = save_coursera_timer_checkpoint(&store, TimerSessionCheckpointInput {
            course_id: "extc_v12".into(),
            session_id: new_sid.clone(),
            cumulative_elapsed_seconds: 180,
            checkpoint_id: "ooo_180".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(c180.sessions[2].actual_elapsed_seconds, 180);
        let c120 = save_coursera_timer_checkpoint(&store, TimerSessionCheckpointInput {
            course_id: "extc_v12".into(),
            session_id: new_sid.clone(),
            cumulative_elapsed_seconds: 120,
            checkpoint_id: "ooo_120".into(),
            expected_version: None,
        }).unwrap();
        assert_eq!(c120.sessions[2].actual_elapsed_seconds, 180, "Late smaller checkpoint must never regress total");

        // Invalid second-session overlap causes entire batch transaction to roll back cleanly leaving preserved sessions intact
        assert!(confirm_coursera_schedule(
            &store,
            ConfirmCourseraScheduleInput {
                course_id: "extc_v12".into(),
                daily_minutes: 30,
                weekday_minutes: None,
                preferred_time_local: "19:00".into(),
                selected_weekdays: vec![1, 3, 5],
                rest_dates: None,
                start_date_local: "2026-12-18".into(),
                deadline_date_local: None,
                timezone_id: None,
                allow_lesson_splitting: None,
                sessions: vec![
                    SaveCourseraScheduleBlockInput {
                        session_number: 1,
                        lesson_ids: vec!["extl_v12".into()],
                        lesson_titles: vec!["Valid".into()],
                        allocations: None,
                        start_sec: now_s + 86_400,
                        end_sec: now_s + 88_200,
                        scheduled_date_local: "2026-12-19".into(),
                        duration_minutes: 30,
                    },
                    SaveCourseraScheduleBlockInput {
                        session_number: 2,
                        lesson_ids: vec!["extl_v12".into()],
                        lesson_titles: vec!["Overlaps Running Session".into()],
                        allocations: None,
                        start_sec: now_s + 300,
                        end_sec: now_s + 1500,
                        scheduled_date_local: "2026-12-18".into(),
                        duration_minutes: 20,
                    },
                ],
            },
        ).is_err());
        let after_fail = get_coursera_course(&store, "extc_v12").unwrap();
        assert_eq!(after_fail.sessions.len(), 3, "Failed schedule confirm must roll back cleanly");

        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn phase04_access_lifecycle_account_switching_and_lesson_url_resolution() {
        let dir = temp_vault_dir("phase04_auth_url");
        let store = LearningStore::new(&dir);

        let c1 = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai".into(),
                original_url: None,
                title: "Agentic AI".into(),
                instructor: Some("Andrew Ng".into()),
                description: None,
                estimated_total_minutes: Some(120),
                daily_minutes: Some(30),
                preferred_time_local: Some("19:00".into()),
                selected_weekdays: Some(vec![1, 2, 3, 4, 5]),
                start_date_local: Some("2026-12-16".into()),
                deadline_date_local: None,
                timezone_id: Some("Asia/Karachi".into()),
                initial_modules: None,
            },
        ).unwrap();
        let c2 = create_coursera_course(
            &store,
            CreateCourseraCourseInput {
                url: "https://www.coursera.org/learn/machine-learning".into(),
                original_url: None,
                title: "Machine Learning".into(),
                instructor: None,
                description: None,
                estimated_total_minutes: Some(60),
                daily_minutes: Some(30),
                preferred_time_local: None,
                selected_weekdays: None,
                start_date_local: None,
                deadline_date_local: None,
                timezone_id: None,
                initial_modules: None,
            },
        ).unwrap();

        let c1_imp = import_coursera_curriculum(
            &store,
            ImportCourseraCurriculumInput {
                course_id: c1.id.clone(),
                replace_existing: false,
                source_type: Some("snapshot".into()),
                snapshot_version: Some("2026-12-15".into()),
                modules: vec![InitialCourseraModuleInput {
                    title: "Module 1".into(),
                    lessons: vec![
                        InitialCourseraLessonInput {
                            title: "Welcome!".into(),
                            lesson_type: "video".into(),
                            estimated_minutes: Some(2),
                            external_url: None,
                        },
                        InitialCourseraLessonInput {
                            title: "What is agentic AI?".into(),
                            lesson_type: "video".into(),
                            estimated_minutes: Some(5),
                            external_url: None,
                        },
                    ],
                }],
            },
        ).unwrap();
        assert_eq!(c1_imp.curriculum_source_type, "snapshot");
        assert_eq!(c1_imp.curriculum_snapshot_version.as_deref(), Some("2026-12-15"));
        let welcome_lesson = &c1_imp.modules[0].lessons[0];
        let matched_lesson = &c1_imp.modules[0].lessons[1];
        assert!(welcome_lesson.external_url.is_none());
        assert_eq!(welcome_lesson.url_verification_status, "missing");
        assert_eq!(
            matched_lesson.external_url.as_deref(),
            Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai")
        );
        assert_eq!(matched_lesson.url_verification_status, "access_dependent");

        assert!(update_coursera_lesson_url(&store, UpdateCourseraLessonUrlInput {
            course_id: c1.id.clone(),
            lesson_id: welcome_lesson.id.clone(),
            external_url: Some("https://www.coursera.org/learn/machine-learning/lecture/abc/intro".into()),
            url_verification_status: "user_confirmed".into(),
        }).is_err(), "Cross-course URL must be rejected");

        assert!(update_coursera_lesson_url(&store, UpdateCourseraLessonUrlInput {
            course_id: c1.id.clone(),
            lesson_id: welcome_lesson.id.clone(),
            external_url: Some("https://www.coursera.org/learn/dlai-agentic-ai".into()),
            url_verification_status: "user_confirmed".into(),
        }).is_err(), "Course home root must not be captured as direct lesson URL");

        let captured = update_coursera_lesson_url(&store, UpdateCourseraLessonUrlInput {
            course_id: c1.id.clone(),
            lesson_id: welcome_lesson.id.clone(),
            external_url: Some("https://www.coursera.org/learn/dlai-agentic-ai/lecture/xyz12/welcome".into()),
            url_verification_status: "user_confirmed".into(),
        }).unwrap();
        assert_eq!(captured.modules[0].lessons[0].url_verification_status, "user_confirmed");

        set_coursera_course_access(&store, SetCourseraCourseAccessInput {
            course_id: c1.id.clone(),
            access_status: "signing_in".into(),
            account_label: Some("Learner A".into()),
            browser_profile_id: Some("coursera_default".into()),
            auth_method: Some("email_password".into()),
            last_error: None,
        }).unwrap();
        set_coursera_course_access(&store, SetCourseraCourseAccessInput {
            course_id: c1.id.clone(),
            access_status: "user_confirmed".into(),
            account_label: Some("Learner A".into()),
            browser_profile_id: Some("coursera_default".into()),
            auth_method: Some("email_password".into()),
            last_error: None,
        }).unwrap();
        set_coursera_course_access(&store, SetCourseraCourseAccessInput {
            course_id: c2.id.clone(),
            access_status: "external_browser_required".into(),
            account_label: Some("Learner A".into()),
            browser_profile_id: Some("coursera_default".into()),
            auth_method: Some("external_browser".into()),
            last_error: Some("Google OAuth requires external browser".into()),
        }).unwrap();

        let invalidated = switch_coursera_account(&store, SwitchCourseraAccountInput {
            browser_profile_id: Some("coursera_default".into()),
            new_account_label: Some("Learner B".into()),
        }).unwrap();
        assert_eq!(invalidated, 2, "Switching account must invalidate both course confirmations");

        let c1_after = get_coursera_course(&store, &c1.id).unwrap();
        let c2_after = get_coursera_course(&store, &c2.id).unwrap();
        assert_eq!(c1_after.access_status, "sign_in_required");
        assert_eq!(c1_after.access_account_label.as_deref(), Some("Learner B"));
        assert!(c1_after.access_confirmed_at_utc.is_none());
        assert_eq!(c2_after.access_status, "sign_in_required");

        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }

}
