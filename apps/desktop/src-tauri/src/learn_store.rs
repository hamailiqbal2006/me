use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::migrations;
use crate::vault_key;

fn default_duration_source() -> String {
    "youtube_oembed".to_string()
}

fn default_verification_state() -> String {
    "verified".to_string()
}

fn default_provider() -> String {
    "youtube_player".to_string()
}

fn default_scheduling_mode() -> String {
    "fixed_duration".to_string()
}

fn default_policy_version() -> String {
    "2026.03.1.2".to_string()
}

fn default_exam_minutes() -> u32 {
    15
}

fn default_exam_sec() -> u64 {
    900
}

fn default_session_mode() -> String {
    "adaptive_daily".to_string()
}

pub const MIN_ORDINARY_DAILY_MINUTES: u32 = 30;

pub(crate) fn derive_short_course_title(title: &str) -> String {
    let raw = title.trim();
    if raw.is_empty() {
        return "Course".to_string();
    }
    let lower = raw.to_lowercase();
    if lower.contains("cs50") {
        if lower.contains("artificial intelligence") || lower.contains("with python") {
            return "CS50 — Artificial Intelligence".to_string();
        }
        if lower.contains("web") {
            return "CS50 — Web Programming".to_string();
        }
        if lower.contains("python") {
            return "CS50 — Python".to_string();
        }
        if lower.contains("sql") || lower.contains("databases") {
            return "CS50 — SQL".to_string();
        }
        if lower.contains("cybersecurity") {
            return "CS50 — Cybersecurity".to_string();
        }
        return "CS50 — Computer Science".to_string();
    }
    if lower.contains("learn ai from zero")
        || (lower.contains("automations") && lower.contains("voice agents"))
    {
        return "AI & Automation".to_string();
    }

    let first_part = raw
        .split(['|', '｜', ':'])
        .next()
        .unwrap_or(raw)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let base = if first_part.len() >= 6 {
        first_part
    } else {
        raw.split_whitespace().collect::<Vec<_>>().join(" ")
    };
    if base.len() <= 34 {
        return base;
    }
    let mut out = String::new();
    for word in base.split_whitespace() {
        let candidate = if out.is_empty() {
            word.to_string()
        } else {
            format!("{out} {word}")
        };
        if candidate.len() > 33 {
            break;
        }
        out = candidate;
    }
    if out.is_empty() {
        base.chars().take(34).collect()
    } else {
        out
    }
}

fn format_hms_clock(total_sec: u64) -> String {
    let h = total_sec / 3600;
    let m = (total_sec % 3600) / 60;
    let s = total_sec % 60;
    format!("{h:02}:{m:02}:{s:02}")
}

fn max_allowed_missing_sec(total_sec: u64) -> u64 {
    if total_sec == 0 {
        return 0;
    }
    2u64.min(total_sec / 100)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceVideoDto {
    pub id: String,
    pub order_index: u32,
    pub video_id: String,
    pub title: String,
    pub channel_name: Option<String>,
    pub duration_sec: u64,
    pub thumbnail_url: Option<String>,
    pub availability: String,
    #[serde(default = "default_duration_source")]
    pub duration_source: String,
    #[serde(default)]
    pub is_live_or_unbounded: bool,
    pub chapters: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedSessionSegmentDto {
    pub id: String,
    pub order_index: u32,
    pub source_video_id: String,
    pub video_id: String,
    pub video_title: String,
    pub start_sec: u64,
    pub end_sec: u64,
    pub duration_sec: u64,
    pub chapter_label: Option<String>,
    pub source_position: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledLearningSessionDto {
    pub id: String,
    pub session_number: u32,
    pub title: String,
    pub total_duration_sec: u64,
    pub segments: Vec<PlannedSessionSegmentDto>,
    pub course_id: String,
    pub plan_id: String,
    pub scheduled_date_local: String,
    pub scheduled_start_utc: String,
    pub scheduled_end_utc: String,
    #[serde(default)]
    pub reserved_end_utc: Option<String>,
    #[serde(default = "default_exam_sec")]
    pub exam_duration_sec: u64,
    pub timezone_id: String,
    pub state: String,
    #[serde(default = "default_session_mode")]
    pub session_mode: String,
    #[serde(default)]
    pub cursor_start_sec: u64,
    #[serde(default)]
    pub cursor_start_video_index: u32,
    #[serde(default)]
    pub target_quota_sec: u64,
    #[serde(default)]
    pub unique_covered_sec: u64,
    #[serde(default)]
    pub skipped_sec: u64,
    pub completed_at_utc: Option<String>,
    pub actual_elapsed_sec: u64,
    pub verified_coverage_sec: u64,
    pub coverage_percent: u32,
    pub assessment_status: String,
    pub xp_pending_event_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningPlaybackCheckpointDto {
    pub session_id: String,
    pub course_id: String,
    pub segment_id: String,
    pub video_id: String,
    pub position_sec: f64,
    pub playback_rate: f64,
    pub furthest_reached_sec: f64,
    pub last_player_state: i32,
    #[serde(default)]
    pub write_seq: u64,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningContentReferenceDto {
    pub id: String,
    pub course_id: String,
    pub session_id: Option<String>,
    pub source_kind: String,
    pub title: String,
    pub content_text: String,
    pub anchor_sec: Option<u64>,
    pub created_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailySkipBudgetDto {
    pub course_id: String,
    pub civil_date_local: String,
    pub timezone_id: String,
    pub limit_sec: u64,
    pub used_sec: u64,
    pub remaining_sec: u64,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningCourseAggregateDto {
    pub id: String,
    pub title: String,
    pub short_title: Option<String>,
    pub source_kind: String,
    pub source_url: String,
    pub normalized_source_key: String,
    pub channel_name: String,
    pub thumbnail_url: Option<String>,
    pub status: String,
    pub metadata_verification_state: String,
    pub metadata_provider: String,
    pub metadata_verified_at_utc: Option<String>,
    pub integrity_status: String,
    pub integrity_reason: Option<String>,
    pub scheduling_mode: String,
    pub plan_version: u32,
    pub policy_version: String,
    pub daily_target_minutes: u32,
    pub exam_duration_minutes: u32,
    pub preferred_start_time_local: String,
    pub selected_weekdays: Vec<u8>,
    pub start_date_local: String,
    pub target_completion_date_local: Option<String>,
    pub timezone_id: String,
    pub total_duration_sec: u64,
    pub completed_sessions_count: u32,
    pub total_sessions_count: u32,
    pub verified_covered_sec: u64,
    pub completion_percent: u32,
    pub created_at_utc: String,
    pub updated_at_utc: String,
    pub videos: Vec<SourceVideoDto>,
    pub sessions: Vec<ScheduledLearningSessionDto>,
    pub checkpoints: HashMap<String, LearningPlaybackCheckpointDto>,
    pub notes: Vec<LearningContentReferenceDto>,
    pub today_skip_allowance: Option<DailySkipBudgetDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayScheduledSessionSummaryDto {
    pub course_id: String,
    pub course_title: String,
    pub course_short_title: Option<String>,
    pub session_id: String,
    pub session_number: u32,
    pub total_sessions: u32,
    pub session_title: String,
    pub scheduled_start_utc: String,
    pub scheduled_end_utc: String,
    pub reserved_end_utc: Option<String>,
    pub duration_minutes: u32,
    pub exam_duration_minutes: u32,
    pub unique_covered_sec: u64,
    pub target_quota_sec: u64,
    pub assessment_status: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyActivityPointDto {
    pub date_local: String,
    pub minutes: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningStatsSummaryDto {
    pub total_verified_learning_sec: u64,
    pub completed_sessions_count: u32,
    pub active_courses_count: u32,
    pub completed_courses_count: u32,
    pub weekly_activity_minutes: Vec<WeeklyActivityPointDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayLearningOverviewDto {
    pub has_active_courses: bool,
    pub repair_required_count: u32,
    pub next_course_id: Option<String>,
    pub next_course_title: Option<String>,
    pub next_course_short_title: Option<String>,
    pub next_course_thumbnail: Option<String>,
    pub next_session_id: Option<String>,
    pub next_session_title: Option<String>,
    pub next_session_number: Option<u32>,
    pub total_sessions: Option<u32>,
    pub scheduled_time_label: Option<String>,
    pub scheduled_date_local: Option<String>,
    pub remaining_duration_sec: Option<u64>,
    pub course_progress_percent: Option<u32>,
    pub resume_position_sec: Option<f64>,
    pub notes_count: Option<u32>,
    pub next_assessment_status: Option<String>,
    pub today_sessions: Vec<TodayScheduledSessionSummaryDto>,
    pub stats: LearningStatsSummaryDto,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCourseInput {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub short_title: Option<String>,
    pub source_kind: String,
    pub source_url: String,
    pub normalized_source_key: String,
    pub channel_name: String,
    pub thumbnail_url: Option<String>,
    #[serde(default = "default_verification_state")]
    pub metadata_verification_state: String,
    #[serde(default = "default_provider")]
    pub metadata_provider: String,
    pub metadata_verified_at_utc: Option<String>,
    #[serde(default = "default_scheduling_mode")]
    pub scheduling_mode: String,
    #[serde(default = "default_policy_version")]
    pub policy_version: String,
    #[serde(default)]
    pub config_hash: String,
    pub created_at_utc: String,
    pub videos: Vec<SourceVideoDto>,
    pub plan_id: String,
    pub segmentation_mode: String,
    pub daily_minutes: u32,
    #[serde(default = "default_exam_minutes")]
    pub exam_duration_minutes: u32,
    pub start_date_local: String,
    pub estimated_completion_date_local: String,
    pub target_completion_date_local: Option<String>,
    pub selected_weekdays: Vec<u8>,
    pub preferred_time_local: String,
    pub timezone_id: String,
    pub total_duration_sec: u64,
    pub sessions: Vec<ScheduledLearningSessionDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepairCourseInput {
    pub course_id: String,
    pub title: String,
    #[serde(default)]
    pub short_title: Option<String>,
    pub channel_name: String,
    pub thumbnail_url: Option<String>,
    #[serde(default = "default_verification_state")]
    pub metadata_verification_state: String,
    #[serde(default = "default_provider")]
    pub metadata_provider: String,
    pub metadata_verified_at_utc: Option<String>,
    #[serde(default = "default_scheduling_mode")]
    pub scheduling_mode: String,
    #[serde(default)]
    pub config_hash: String,
    pub updated_at_utc: String,
    pub videos: Vec<SourceVideoDto>,
    pub plan_id: String,
    pub segmentation_mode: String,
    pub daily_minutes: u32,
    #[serde(default = "default_exam_minutes")]
    pub exam_duration_minutes: u32,
    pub start_date_local: String,
    pub estimated_completion_date_local: String,
    pub target_completion_date_local: Option<String>,
    pub selected_weekdays: Vec<u8>,
    pub preferred_time_local: String,
    pub timezone_id: String,
    pub total_duration_sec: u64,
    pub sessions: Vec<ScheduledLearningSessionDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCheckpointInput {
    pub session_id: String,
    pub course_id: String,
    pub segment_id: String,
    pub video_id: String,
    pub position_sec: f64,
    pub playback_rate: f64,
    pub furthest_reached_sec: f64,
    pub last_player_state: i32,
    #[serde(default)]
    pub write_seq: u64,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordWatchTickInput {
    pub session_id: String,
    pub segment_id: String,
    pub start_sec: f64,
    pub end_sec: f64,
    pub add_elapsed_sec: f64,
    pub recorded_at_utc: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchTickPersistedSummary {
    pub session_id: String,
    pub actual_elapsed_sec: u64,
    pub verified_coverage_sec: u64,
    pub unique_covered_sec: u64,
    pub skipped_sec: u64,
    pub target_quota_sec: u64,
    pub missing_sec: u64,
    pub allowed_missing_sec: u64,
    pub coverage_percent: u32,
    pub eligible_for_completion: bool,
    pub session_state: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptIntentionalSkipInput {
    pub skip_id: String,
    pub course_id: String,
    pub session_id: String,
    pub segment_id: String,
    pub source_video_id: String,
    pub video_id: String,
    pub civil_date_local: String,
    pub timezone_id: String,
    pub from_sec: f64,
    pub to_sec: f64,
    pub reason: String,
    pub now_utc: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptIntentionalSkipResult {
    pub accepted: bool,
    pub should_snap_back: bool,
    pub snap_back_sec: f64,
    pub target_sec: f64,
    pub net_skipped_sec: u64,
    pub budget: DailySkipBudgetDto,
    pub summary: WatchTickPersistedSummary,
    pub adaptive_extended_end_sec: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoundaryRecoveryResult {
    pub mode: String,
    pub resume_target_sec: f64,
    pub segment_id: String,
    pub video_id: String,
    pub missing_sec: u64,
    pub adaptive_end_sec: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyShortPlanUpgradePreviewDto {
    pub course_id: String,
    pub course_title: String,
    pub current_daily_minutes: u32,
    pub proposed_daily_minutes: u32,
    pub remaining_source_sec: u64,
    pub completed_sessions_preserved: u32,
    pub estimated_remaining_sessions: u32,
    pub updated_completion_date_local: String,
    pub exam_duration_minutes: u32,
    pub conflict_count: u32,
    pub conflict_summary: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteSessionInput {
    pub session_id: String,
    pub course_id: String,
    pub completed_at_utc: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteSessionOutcome {
    pub session_id: String,
    pub course_id: String,
    pub course_completed: bool,
    pub next_ready_session_id: Option<String>,
    pub verified_content_sec: u64,
    pub actual_elapsed_sec: u64,
    pub source_coverage_percent: u32,
    pub xp_pending_event_id: String,
    pub xp_eligible_minutes: u32,
    pub xp_sync_state: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionOutboxItemDto {
    pub id: String,
    pub course_id: String,
    pub session_id: String,
    pub event_id: String,
    pub xp_eligible_minutes: u32,
    pub event_kind: String,
    pub assessment_id: Option<String>,
    pub score_percent: Option<u32>,
    pub status: String,
    pub reason: Option<String>,
    pub created_at_utc: String,
    pub updated_at_utc: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegenerateFuturePlanInput {
    pub course_id: String,
    pub plan_id: String,
    #[serde(default = "default_scheduling_mode")]
    pub scheduling_mode: String,
    #[serde(default)]
    pub config_hash: String,
    pub segmentation_mode: String,
    pub daily_minutes: u32,
    #[serde(default = "default_exam_minutes")]
    pub exam_duration_minutes: u32,
    pub start_date_local: String,
    pub estimated_completion_date_local: String,
    pub target_completion_date_local: Option<String>,
    pub selected_weekdays: Vec<u8>,
    pub preferred_time_local: String,
    pub timezone_id: String,
    pub updated_at_utc: String,
    pub future_sessions: Vec<ScheduledLearningSessionDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertNoteInput {
    pub id: String,
    pub course_id: String,
    pub session_id: Option<String>,
    pub source_kind: String,
    pub title: String,
    pub content_text: String,
    pub anchor_sec: Option<u64>,
    pub now_utc: String,
}

pub struct LearningStore {
    pub vault_dir: PathBuf,
    pub db_path: PathBuf,
    pub(crate) lock: Mutex<()>,
}

impl LearningStore {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            vault_dir: app_data_dir.join("vault"),
            db_path: app_data_dir.join("me_learning.db"),
            lock: Mutex::new(()),
        }
    }

    pub(crate) fn open_conn(&self) -> Result<Connection, String> {
        let key = vault_key::ensure_database_key(&self.vault_dir, &self.db_path)?;
        migrations::open_and_migrate(&self.db_path, &key)
    }

    pub fn create_course_with_plan(
        &self,
        input: CreateCourseInput,
    ) -> Result<LearningCourseAggregateDto, String> {
        self.create_course_with_plan_inner(input, true)
    }

    pub(crate) fn create_course_with_plan_inner(
        &self,
        input: CreateCourseInput,
        enforce_min_30m: bool,
    ) -> Result<LearningCourseAggregateDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if !matches!(
            input.scheduling_mode.as_str(),
            "fixed_duration" | "target_deadline"
        ) {
            return Err("Invalid scheduling mode.".to_string());
        }
        if enforce_min_30m && input.daily_minutes < MIN_ORDINARY_DAILY_MINUTES {
            return Err(format!(
                "Ordinary daily learning commitments must be at least {MIN_ORDINARY_DAILY_MINUTES} minutes."
            ));
        }
        let (integrity_status, initial_status) = validate_course_plan_invariants(
            &input.title,
            input.daily_minutes,
            &input.selected_weekdays,
            &input.metadata_verification_state,
            input.total_duration_sec,
            &input.videos,
            &input.sessions,
            true,
        )?;

        let mut conn = self.open_conn()?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed starting transaction: {e}"))?;

        let existing: Option<String> = tx
            .query_row(
                "SELECT id FROM courses WHERE normalized_source_key = ?1 LIMIT 1",
                params![input.normalized_source_key],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("Duplicate check failed: {e}"))?;
        if existing.is_some() {
            return Err("This YouTube course URL is already in your library.".to_string());
        }

        let derived_short = derive_short_course_title(input.title.trim());
        let short_title_opt = Some(
            input
                .short_title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case(input.title.trim()))
                .map(|s| s.to_string())
                .unwrap_or(derived_short),
        );
        let exam_min = input.exam_duration_minutes.min(180);

        tx.execute(
            "INSERT INTO courses (
                id, title, short_title, source_kind, normalized_source_key, canonical_url, channel_name, thumbnail_url,
                status, total_duration_sec, created_at_utc, updated_at_utc,
                metadata_verification_state, metadata_provider, metadata_verified_at_utc,
                integrity_status, integrity_reason, scheduling_mode, policy_version, plan_version, exam_duration_minutes
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?12, ?13, ?14, ?15, NULL, ?16, ?17, 1, ?18)",
            params![
                input.id,
                input.title.trim(),
                short_title_opt,
                input.source_kind,
                input.normalized_source_key,
                input.source_url,
                input.channel_name,
                input.thumbnail_url,
                initial_status,
                input.total_duration_sec as i64,
                input.created_at_utc,
                input.metadata_verification_state,
                input.metadata_provider,
                input.metadata_verified_at_utc,
                integrity_status,
                input.scheduling_mode,
                input.policy_version,
                exam_min as i64
            ],
        )
        .map_err(|e| format!("Failed inserting course: {e}"))?;

        for v in &input.videos {
            let chapters_json = v
                .chapters
                .as_ref()
                .map(|c| serde_json::to_string(c).unwrap_or_else(|_| "[]".to_string()));
            tx.execute(
                "INSERT INTO source_videos (id, course_id, order_index, video_id, title, channel_name, duration_sec, thumbnail_url, availability, chapters_json, duration_source, is_live_or_unbounded)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    v.id,
                    input.id,
                    v.order_index as i64,
                    v.video_id,
                    v.title,
                    v.channel_name,
                    v.duration_sec as i64,
                    v.thumbnail_url,
                    v.availability,
                    chapters_json,
                    v.duration_source,
                    if v.is_live_or_unbounded { 1 } else { 0 }
                ],
            )
            .map_err(|e| format!("Failed inserting source video: {e}"))?;
        }

        let weekdays_json =
            serde_json::to_string(&input.selected_weekdays).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local, is_active, created_at_utc, scheduling_mode, config_hash, exam_duration_minutes)
             VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11, ?12, ?13, ?14)",
            params![
                input.plan_id,
                input.id,
                input.segmentation_mode,
                input.daily_minutes as i64,
                input.start_date_local,
                input.estimated_completion_date_local,
                weekdays_json,
                input.preferred_time_local,
                input.timezone_id,
                input.target_completion_date_local,
                input.created_at_utc,
                input.scheduling_mode,
                input.config_hash,
                exam_min as i64
            ],
        )
        .map_err(|e| format!("Failed inserting learning plan: {e}"))?;

        for sess in &input.sessions {
            insert_session_with_segments_tx(&tx, &input.id, &input.plan_id, sess)?;
        }

        tx.commit()
            .map_err(|e| format!("Failed committing course creation: {e}"))?;

        load_course_aggregate_conn(&conn, &input.id)
    }

    pub fn list_courses(&self, today_local_date: Option<&str>) -> Result<Vec<LearningCourseAggregateDto>, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        audit_existing_courses_conn(&conn)?;
        if let Some(today) = today_local_date {
            reconcile_overdue_sessions(&conn, today)?;
        }
        let mut stmt = conn
            .prepare("SELECT id FROM courses ORDER BY CASE integrity_status WHEN 'repair_required' THEN 0 ELSE 1 END, CASE status WHEN 'active' THEN 1 WHEN 'paused' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END, updated_at_utc DESC")
            .map_err(|e| format!("Failed listing courses: {e}"))?;
        let ids: Vec<String> = stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| format!("Failed mapping course IDs: {e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Failed reading course IDs: {e}"))?;

        let mut out = Vec::with_capacity(ids.len());
        for id in ids {
            out.push(load_course_aggregate_conn(&conn, &id)?);
        }
        Ok(out)
    }

    pub fn get_course_aggregate(
        &self,
        course_id: &str,
        today_local_date: Option<&str>,
    ) -> Result<LearningCourseAggregateDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        audit_existing_courses_conn(&conn)?;
        if let Some(today) = today_local_date {
            reconcile_overdue_sessions(&conn, today)?;
        }
        load_course_aggregate_conn(&conn, course_id)
    }

    pub fn save_playback_checkpoint(&self, input: SaveCheckpointInput) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if !input.position_sec.is_finite() || input.position_sec < 0.0 {
            return Err("Checkpoint positionSec must be non-negative and finite.".to_string());
        }
        if !input.playback_rate.is_finite() || input.playback_rate <= 0.0 {
            return Err("Checkpoint playbackRate must be positive.".to_string());
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| format!("Transaction failed: {e}"))?;

        let existing_seq: i64 = tx
            .query_row(
                "SELECT write_seq FROM playback_checkpoints WHERE session_id = ?1",
                params![input.session_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(-1);

        if input.write_seq > 0 && (input.write_seq as i64) <= existing_seq {
            return Ok(());
        }
        let effective_seq = if input.write_seq > 0 {
            input.write_seq as i64
        } else {
            existing_seq.max(0) + 1
        };

        tx.execute(
            "INSERT INTO playback_checkpoints (session_id, course_id, segment_id, video_id, position_sec, playback_rate, furthest_reached_sec, last_player_state, write_seq, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(session_id) DO UPDATE SET
               segment_id = excluded.segment_id,
               video_id = excluded.video_id,
               position_sec = excluded.position_sec,
               playback_rate = excluded.playback_rate,
               furthest_reached_sec = MAX(playback_checkpoints.furthest_reached_sec, excluded.furthest_reached_sec),
               last_player_state = excluded.last_player_state,
               write_seq = excluded.write_seq,
               updated_at_utc = excluded.updated_at_utc",
            params![
                input.session_id,
                input.course_id,
                input.segment_id,
                input.video_id,
                input.position_sec,
                input.playback_rate,
                input.furthest_reached_sec,
                input.last_player_state,
                effective_seq,
                input.updated_at_utc
            ],
        )
        .map_err(|e| format!("Failed saving playback checkpoint: {e}"))?;

        let seg_start_f: f64 = tx
            .query_row(
                "SELECT COALESCE(MIN(start_sec), 0) FROM learning_session_segments WHERE session_id = ?1",
                params![input.session_id],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0) as f64;
        let session_has_coverage: bool = tx
            .query_row(
                "SELECT COALESCE(unique_covered_sec, 0) > 0 FROM learning_sessions WHERE id = ?1",
                params![input.session_id],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0)
            != 0;
        let active_study_started =
            input.last_player_state == 1 || session_has_coverage || input.position_sec > seg_start_f + 1.0;

        if active_study_started {
            // Only ONE session per course may hold 'in_progress' at a time;
            // secondary partial sessions remain explicitly paused ('Saved for later').
            tx.execute(
                "UPDATE learning_sessions
                 SET state = CASE WHEN unique_covered_sec > 0 THEN 'paused' ELSE 'ready' END
                 WHERE course_id = ?1 AND id != ?2 AND state = 'in_progress'",
                params![input.course_id, input.session_id],
            )
            .map_err(|e| format!("Failed demoting competing in_progress sessions: {e}"))?;

            tx.execute(
                "UPDATE learning_sessions
                 SET state = CASE WHEN state IN ('upcoming', 'ready', 'missed', 'paused') THEN 'in_progress' ELSE state END
                 WHERE id = ?1",
                params![input.session_id],
            )
            .map_err(|e| format!("Failed updating session in_progress state: {e}"))?;
        }

        tx.execute(
            "UPDATE courses SET updated_at_utc = ?1 WHERE id = ?2",
            params![input.updated_at_utc, input.course_id],
        )
        .map_err(|e| format!("Failed touching course updated_at: {e}"))?;

        tx.commit().map_err(|e| format!("Failed committing checkpoint: {e}"))
    }

    pub fn record_watched_interval(
        &self,
        input: RecordWatchTickInput,
    ) -> Result<WatchTickPersistedSummary, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if !input.start_sec.is_finite()
            || !input.end_sec.is_finite()
            || input.end_sec <= input.start_sec
            || input.start_sec < 0.0
        {
            return Err("Invalid watched interval bounds.".to_string());
        }
        if (input.end_sec - input.start_sec) > 20.0 {
            return Err("Rejected suspicious bulk watch interval exceeding poll verification limit.".to_string());
        }

        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| format!("Transaction failed: {e}"))?;

        let (seg_start, seg_end, integrity_status): (f64, f64, String) = tx
            .query_row(
                "SELECT seg.start_sec, seg.end_sec, c.integrity_status
                 FROM learning_session_segments seg
                 JOIN courses c ON c.id = seg.course_id
                 WHERE seg.id = ?1 AND seg.session_id = ?2",
                params![input.segment_id, input.session_id],
                |r| Ok((r.get::<_, i64>(0)? as f64, r.get::<_, i64>(1)? as f64, r.get(2)?)),
            )
            .map_err(|_| "Session segment not found for watch recording.".to_string())?;

        if integrity_status != "ok" {
            return Err("Course requires verification or repair before recording watch completion.".to_string());
        }

        let clamped_start = input.start_sec.max(seg_start).min(seg_end);
        let clamped_end = input.end_sec.max(seg_start).min(seg_end);
        if clamped_end <= clamped_start {
            return recompute_session_coverage_tx(&tx, &input.session_id);
        }

        let inserted = tx.execute(
            "INSERT INTO watched_intervals (session_id, segment_id, start_sec, end_sec, recorded_at_utc)
             SELECT ?1, ?2, ?3, ?4, ?5
             WHERE NOT EXISTS (
                SELECT 1 FROM watched_intervals
                WHERE session_id = ?1 AND segment_id = ?2 AND start_sec = ?3
                  AND end_sec = ?4 AND recorded_at_utc = ?5
             )",
            params![
                input.session_id,
                input.segment_id,
                clamped_start,
                clamped_end,
                input.recorded_at_utc
            ],
        )
        .map_err(|e| format!("Failed inserting watched interval: {e}"))?;

        let add_sec = if inserted == 0 { 0 } else { input.add_elapsed_sec.max(0.0).min(15.0).round() as i64 };
        tx.execute(
            "UPDATE learning_sessions SET actual_elapsed_sec = actual_elapsed_sec + ?1 WHERE id = ?2",
            params![add_sec, input.session_id],
        )
        .map_err(|e| format!("Failed incrementing actual_elapsed_sec: {e}"))?;

        let summary = recompute_session_coverage_tx(&tx, &input.session_id)?;
        // NEVER set 'exam_ready' or assessment_status='ready' here; only mark content_complete.
        // Actual 'exam_ready' requires persisting a validated 30Q grounded assessment in save_exam_coverage_and_assessment.
        tx.execute(
            "UPDATE learning_sessions
             SET verified_coverage_sec = ?1,
                 unique_covered_sec = ?2,
                 skipped_sec = ?3,
                 coverage_percent = ?4,
                 state = CASE
                   WHEN ?5 = 1 AND exam_duration_sec > 0 AND state IN ('upcoming', 'ready', 'in_progress', 'paused', 'incomplete_coverage') THEN 'content_complete'
                   WHEN ?5 = 0 AND state = 'content_complete' THEN 'in_progress'
                   ELSE state
                 END,
                 assessment_status = CASE
                   WHEN ?5 = 1 AND exam_duration_sec > 0 AND assessment_status = 'not_implemented' THEN 'pending'
                   ELSE assessment_status
                 END
             WHERE id = ?6",
            params![
                summary.verified_coverage_sec as i64,
                summary.unique_covered_sec as i64,
                summary.skipped_sec as i64,
                summary.coverage_percent as i64,
                if summary.eligible_for_completion { 1 } else { 0 },
                input.session_id
            ],
        )
        .map_err(|e| format!("Failed updating coverage summary: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Failed committing watched interval: {e}"))?;

        let final_summary = summary;
        Ok(final_summary)
    }

    pub fn get_daily_skip_budget(
        &self,
        course_id: &str,
        civil_date_local: &str,
        timezone_id: &str,
        now_utc: &str,
    ) -> Result<DailySkipBudgetDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        ensure_daily_skip_budget_conn(&conn, course_id, civil_date_local, timezone_id, now_utc)
    }

    pub fn accept_intentional_skip(
        &self,
        input: AcceptIntentionalSkipInput,
    ) -> Result<AcceptIntentionalSkipResult, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if !input.from_sec.is_finite()
            || !input.to_sec.is_finite()
            || input.from_sec < 0.0
            || input.to_sec <= input.from_sec
        {
            return Err("Invalid forward skip interval.".to_string());
        }
        if !matches!(
            input.reason.as_str(),
            "explicit_skip_control" | "native_seek_forward"
        ) {
            return Err("Invalid skip reason.".to_string());
        }

        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let (integrity_status, vid_duration): (String, u64) = tx
            .query_row(
                "SELECT c.integrity_status, sv.duration_sec
                 FROM courses c
                 JOIN source_videos sv ON sv.course_id = c.id
                 WHERE c.id = ?1 AND sv.id = ?2",
                params![input.course_id, input.source_video_id],
                |r| Ok((r.get(0)?, r.get::<_, i64>(1)?.max(1) as u64)),
            )
            .map_err(|_| "Course source video not found for skip evaluation.".to_string())?;

        if integrity_status != "ok" {
            return Err("Course requires verification or repair before skipping.".to_string());
        }

        let budget = ensure_daily_skip_budget_conn(
            &tx,
            &input.course_id,
            &input.civil_date_local,
            &input.timezone_id,
            &input.now_utc,
        )?;
        let summary_before = recompute_session_coverage_tx(&tx, &input.session_id)?;

        let safe_from = input.from_sec.max(0.0).min(vid_duration as f64);
        let safe_to = input.to_sec.max(0.0).min(vid_duration as f64);
        if safe_to <= safe_from {
            return Ok(AcceptIntentionalSkipResult {
                accepted: false,
                should_snap_back: false,
                snap_back_sec: safe_from,
                target_sec: safe_from,
                net_skipped_sec: 0,
                budget,
                summary: summary_before,
                adaptive_extended_end_sec: safe_from.round() as u64,
                message: "Already at the end of this video.".to_string(),
            });
        }

        let mut covered_raw: Vec<(f64, f64)> = Vec::new();
        {
            let mut w_stmt = tx
                .prepare(
                    "SELECT wi.start_sec, wi.end_sec
                     FROM watched_intervals wi
                     JOIN learning_session_segments seg ON seg.id = wi.segment_id
                     WHERE wi.session_id = ?1 AND seg.source_video_id = ?2",
                )
                .map_err(|e| e.to_string())?;
            let rows = w_stmt
                .query_map(params![input.session_id, input.source_video_id], |r| {
                    Ok((r.get::<_, f64>(0)?, r.get::<_, f64>(1)?))
                })
                .map_err(|e| e.to_string())?;
            for row in rows {
                covered_raw.push(row.map_err(|e| e.to_string())?);
            }
        }
        {
            let mut s_stmt = tx
                .prepare(
                    "SELECT start_sec, end_sec
                     FROM skipped_intervals
                     WHERE session_id = ?1 AND source_video_id = ?2",
                )
                .map_err(|e| e.to_string())?;
            let rows = s_stmt
                .query_map(params![input.session_id, input.source_video_id], |r| {
                    Ok((r.get::<_, i64>(0)? as f64, r.get::<_, i64>(1)? as f64))
                })
                .map_err(|e| e.to_string())?;
            for row in rows {
                covered_raw.push(row.map_err(|e| e.to_string())?);
            }
        }

        let merged_covered = merge_intervals_rust(covered_raw, 0.0, vid_duration as f64);
        let net_uncovered = subtract_intervals_rust(vec![(safe_from, safe_to)], &merged_covered);
        let net_skipped_sec: u64 = net_uncovered
            .iter()
            .map(|(a, b)| (b - a).max(0.0))
            .sum::<f64>()
            .round() as u64;

        if net_skipped_sec == 0 {
            tx.execute(
                "INSERT INTO playback_checkpoints (session_id, course_id, segment_id, video_id, position_sec, playback_rate, furthest_reached_sec, last_player_state, write_seq, updated_at_utc)
                 VALUES (?1, ?2, ?3, ?4, ?5, 1.0, ?5, 1, 1, ?6)
                 ON CONFLICT(session_id) DO UPDATE SET
                   segment_id = excluded.segment_id,
                   video_id = excluded.video_id,
                   position_sec = excluded.position_sec,
                   furthest_reached_sec = MAX(playback_checkpoints.furthest_reached_sec, excluded.furthest_reached_sec),
                   write_seq = playback_checkpoints.write_seq + 1,
                   updated_at_utc = excluded.updated_at_utc",
                params![
                    input.session_id,
                    input.course_id,
                    input.segment_id,
                    input.video_id,
                    safe_to,
                    input.now_utc
                ],
            )
            .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
            return Ok(AcceptIntentionalSkipResult {
                accepted: true,
                should_snap_back: false,
                snap_back_sec: safe_from,
                target_sec: safe_to,
                net_skipped_sec: 0,
                budget,
                summary: summary_before,
                adaptive_extended_end_sec: safe_to.round() as u64,
                message: "Jumped inside already covered content.".to_string(),
            });
        }

        if budget.remaining_sec == 0 || net_skipped_sec > budget.remaining_sec {
            let msg = if budget.remaining_sec == 0 {
                "Today's 10-minute skip allowance is exhausted.".to_string()
            } else {
                format!(
                    "Skip of {}s exceeds remaining {}s daily allowance.",
                    net_skipped_sec, budget.remaining_sec
                )
            };
            return Ok(AcceptIntentionalSkipResult {
                accepted: false,
                should_snap_back: input.reason == "native_seek_forward",
                snap_back_sec: safe_from,
                target_sec: safe_from,
                net_skipped_sec: 0,
                budget,
                summary: summary_before,
                adaptive_extended_end_sec: safe_from.round() as u64,
                message: msg,
            });
        }

        let new_used = (budget.used_sec + net_skipped_sec).min(budget.limit_sec);
        let new_remaining = budget.limit_sec.saturating_sub(new_used);
        tx.execute(
            "UPDATE daily_skip_budgets SET used_sec = ?1, updated_at_utc = ?2 WHERE course_id = ?3 AND civil_date_local = ?4",
            params![new_used as i64, input.now_utc, input.course_id, input.civil_date_local],
        )
        .map_err(|e| e.to_string())?;

        for (idx, (a, b)) in net_uncovered.iter().enumerate() {
            let s_i = a.round().max(0.0) as i64;
            let e_i = b.round().max((s_i + 1) as f64) as i64;
            let span_sec = (e_i - s_i).max(1);
            let row_id = if net_uncovered.len() == 1 {
                input.skip_id.clone()
            } else {
                format!("{}_{}", input.skip_id, idx)
            };
            tx.execute(
                "INSERT INTO skipped_intervals (id, course_id, session_id, civil_date_local, source_video_id, video_id, start_sec, end_sec, skipped_sec, reason, created_at_utc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    row_id,
                    input.course_id,
                    input.session_id,
                    input.civil_date_local,
                    input.source_video_id,
                    input.video_id,
                    s_i,
                    e_i,
                    span_sec,
                    input.reason,
                    input.now_utc
                ],
            )
            .map_err(|e| format!("Failed saving skipped interval: {e}"))?;
        }

        let adaptive_extended_end_sec =
            extend_adaptive_session_segments_tx(&tx, &input.course_id, &input.session_id)?;

        // Update active session title cleanly to match new adaptive boundary & reconcile EVERY future session!
        reconcile_future_sessions_after_adaptive_shift_tx(
            &tx,
            &input.course_id,
            &input.session_id,
            &input.now_utc,
        )?;

        tx.execute(
            "INSERT INTO playback_checkpoints (session_id, course_id, segment_id, video_id, position_sec, playback_rate, furthest_reached_sec, last_player_state, write_seq, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, 1.0, ?5, 1, 1, ?6)
             ON CONFLICT(session_id) DO UPDATE SET
               segment_id = excluded.segment_id,
               video_id = excluded.video_id,
               position_sec = excluded.position_sec,
               furthest_reached_sec = MAX(playback_checkpoints.furthest_reached_sec, excluded.furthest_reached_sec),
               write_seq = playback_checkpoints.write_seq + 1,
               updated_at_utc = excluded.updated_at_utc",
            params![
                input.session_id,
                input.course_id,
                input.segment_id,
                input.video_id,
                safe_to,
                input.now_utc
            ],
        )
        .map_err(|e| e.to_string())?;

        let summary_after = recompute_session_coverage_tx(&tx, &input.session_id)?;
        tx.execute(
            "UPDATE learning_sessions
             SET verified_coverage_sec = ?1,
                 unique_covered_sec = ?2,
                 skipped_sec = ?3,
                 coverage_percent = ?4,
                 state = CASE
                   WHEN ?5 = 1 AND exam_duration_sec > 0 AND state IN ('ready', 'in_progress', 'paused', 'incomplete_coverage') THEN 'content_complete'
                   WHEN state IN ('ready', 'upcoming', 'paused') THEN 'in_progress'
                   ELSE state
                 END
             WHERE id = ?6",
            params![
                summary_after.verified_coverage_sec as i64,
                summary_after.unique_covered_sec as i64,
                summary_after.skipped_sec as i64,
                summary_after.coverage_percent as i64,
                if summary_after.eligible_for_completion { 1 } else { 0 },
                input.session_id
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;

        Ok(AcceptIntentionalSkipResult {
            accepted: true,
            should_snap_back: false,
            snap_back_sec: safe_from,
            target_sec: safe_to,
            net_skipped_sec,
            budget: DailySkipBudgetDto {
                course_id: input.course_id,
                civil_date_local: input.civil_date_local,
                timezone_id: input.timezone_id,
                limit_sec: budget.limit_sec,
                used_sec: new_used,
                remaining_sec: new_remaining,
                updated_at_utc: input.now_utc,
            },
            summary: summary_after,
            adaptive_extended_end_sec,
            message: format!(
                "Skipped {}s. Session boundary extended so full study quota remains intact.",
                net_skipped_sec
            ),
        })
    }

    pub fn complete_learning_session(
        &self,
        input: CompleteSessionInput,
    ) -> Result<CompleteSessionOutcome, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| format!("Transaction failed: {e}"))?;

        let (current_state, integrity_status, ver_state): (String, String, String) = tx
            .query_row(
                "SELECT ls.state, c.integrity_status, c.metadata_verification_state
                 FROM learning_sessions ls
                 JOIN courses c ON c.id = ls.course_id
                 WHERE ls.id = ?1 AND ls.course_id = ?2",
                params![input.session_id, input.course_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(|_| "Session not found for completion.".to_string())?;
        if integrity_status != "ok" || ver_state != "verified" {
            return Err("Verify or repair this course before completing sessions or claiming XP.".to_string());
        }
        if current_state == "completed" {
            return Err("Session is already completed; duplicate XP emission blocked.".to_string());
        }

        let summary = recompute_session_coverage_tx(&tx, &input.session_id)?;
        if !summary.eligible_for_completion {
            let total = summary.verified_coverage_sec + summary.missing_sec;
            return Err(format!(
                "{}s of this session remains unwatched ({}s / {}s verified). Watch the full session without skipping ahead.",
                summary.missing_sec,
                summary.verified_coverage_sec,
                total
            ));
        }

        let actual_elapsed_sec: u64 = tx
            .query_row(
                "SELECT actual_elapsed_sec FROM learning_sessions WHERE id = ?1",
                params![input.session_id],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|e| e.to_string())?
            .max(0) as u64;

        let bounded_min = actual_elapsed_sec.min(summary.verified_coverage_sec) / 60;
        let xp_eligible_minutes = bounded_min as u32;
        let xp_event_id = format!("learn_complete:{}", input.session_id);
        let comp_id = format!("comp_{}", input.session_id);
        let outbox_id = format!("outbox_{}", input.session_id);

        tx.execute(
            "INSERT INTO learning_completions (id, session_id, course_id, completed_at_utc, verified_content_sec, actual_elapsed_sec, source_coverage_percent, xp_pending_event_id, xp_eligible_minutes, xp_sync_state)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending_progression_persistence')",
            params![
                comp_id,
                input.session_id,
                input.course_id,
                input.completed_at_utc,
                summary.verified_coverage_sec as i64,
                actual_elapsed_sec as i64,
                summary.coverage_percent as i64,
                xp_event_id,
                xp_eligible_minutes as i64
            ],
        )
        .map_err(|e| format!("Failed recording session completion: {e}"))?;

        tx.execute(
            "INSERT OR IGNORE INTO progression_outbox (id, course_id, session_id, event_id, xp_eligible_minutes, status, reason, created_at_utc, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending', NULL, ?6, ?6)",
            params![
                outbox_id,
                input.course_id,
                input.session_id,
                xp_event_id,
                xp_eligible_minutes as i64,
                input.completed_at_utc
            ],
        )
        .map_err(|e| format!("Failed recording durable XP outbox event: {e}"))?;

        tx.execute(
            "UPDATE learning_sessions
             SET state = 'completed',
                 completed_at_utc = ?1,
                 verified_coverage_sec = ?2,
                 coverage_percent = ?3,
                 xp_pending_event_id = ?4
             WHERE id = ?5",
            params![
                input.completed_at_utc,
                summary.verified_coverage_sec as i64,
                summary.coverage_percent as i64,
                xp_event_id,
                input.session_id
            ],
        )
        .map_err(|e| format!("Failed marking session completed: {e}"))?;

        let next_ready: Option<String> = tx
            .query_row(
                "SELECT id FROM learning_sessions
                 WHERE course_id = ?1 AND state IN ('upcoming', 'rescheduled', 'missed')
                 ORDER BY session_number ASC LIMIT 1",
                params![input.course_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some(ref next_id) = next_ready {
            tx.execute(
                "UPDATE learning_sessions SET state = 'ready' WHERE id = ?1",
                params![next_id],
            )
            .map_err(|e| e.to_string())?;
        }

        let remaining_uncompleted: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM learning_sessions
                 WHERE course_id = ?1 AND state != 'completed'
                   AND plan_id = (SELECT id FROM learning_plans WHERE course_id = ?1 AND is_active = 1 LIMIT 1)",
                params![input.course_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;

        let course_completed = remaining_uncompleted == 0;
        let next_course_status = if course_completed { "completed" } else { "active" };
        tx.execute(
            "UPDATE courses SET status = ?1, updated_at_utc = ?2 WHERE id = ?3",
            params![next_course_status, input.completed_at_utc, input.course_id],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| format!("Failed committing completion: {e}"))?;

        Ok(CompleteSessionOutcome {
            session_id: input.session_id,
            course_id: input.course_id,
            course_completed,
            next_ready_session_id: next_ready,
            verified_content_sec: summary.verified_coverage_sec,
            actual_elapsed_sec,
            source_coverage_percent: summary.coverage_percent,
            xp_pending_event_id: xp_event_id,
            xp_eligible_minutes,
            xp_sync_state: "pending_progression_persistence".to_string(),
        })
    }

    pub fn flag_course_repair_required(
        &self,
        course_id: &str,
        reason: &str,
        updated_at_utc: &str,
    ) -> Result<LearningCourseAggregateDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        conn.execute(
            "UPDATE courses
             SET integrity_status = 'repair_required',
                 metadata_verification_state = 'repair_required',
                 integrity_reason = ?1,
                 updated_at_utc = ?2
             WHERE id = ?3",
            params![reason.trim(), updated_at_utc, course_id],
        )
        .map_err(|e| format!("Failed flagging course for repair: {e}"))?;
        load_course_aggregate_conn(&conn, course_id)
    }

    pub fn repair_course_with_verified_metadata(
        &self,
        input: RepairCourseInput,
    ) -> Result<LearningCourseAggregateDto, String> {
        self.repair_course_with_verified_metadata_inner(input, true)
    }

    pub(crate) fn repair_course_with_verified_metadata_inner(
        &self,
        input: RepairCourseInput,
        enforce_min_30m: bool,
    ) -> Result<LearningCourseAggregateDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if input.metadata_verification_state != "verified" {
            return Err("Repair requires verified source durations from YouTube.".to_string());
        }
        if !matches!(
            input.scheduling_mode.as_str(),
            "fixed_duration" | "target_deadline"
        ) {
            return Err("Invalid scheduling mode during course repair.".to_string());
        }
        if enforce_min_30m && input.daily_minutes < MIN_ORDINARY_DAILY_MINUTES {
            return Err(format!(
                "Ordinary daily learning commitments must be at least {MIN_ORDINARY_DAILY_MINUTES} minutes."
            ));
        }
        validate_course_plan_invariants(
            &input.title,
            input.daily_minutes,
            &input.selected_weekdays,
            &input.metadata_verification_state,
            input.total_duration_sec,
            &input.videos,
            &input.sessions,
            true,
        )?;

        let mut conn = self.open_conn()?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed starting repair transaction: {e}"))?;

        let existing_exists: bool = tx
            .query_row(
                "SELECT 1 FROM courses WHERE id = ?1",
                params![input.course_id],
                |_| Ok(true),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(false);
        if !existing_exists {
            return Err("Course to repair was not found.".to_string());
        }

        // Revoke any invalid historical completion & outbox claims linked to corrupted sessions
        tx.execute(
            "UPDATE learning_completions
             SET xp_sync_state = 'corrected_revoked'
             WHERE course_id = ?1",
            params![input.course_id],
        )
        .map_err(|e| format!("Failed revoking stale completions during repair: {e}"))?;

        tx.execute(
            "UPDATE progression_outbox
             SET status = 'revoked',
                 reason = 'Course metadata repaired from invalid duration/schedule',
                 updated_at_utc = ?1
             WHERE course_id = ?2 AND status != 'revoked'",
            params![input.updated_at_utc, input.course_id],
        )
        .map_err(|e| format!("Failed revoking outbox events during repair: {e}"))?;

        // Clean broken checkpoints/intervals/sessions/videos while leaving notes (`course_content_refs`) intact!
        tx.execute(
            "DELETE FROM playback_checkpoints WHERE course_id = ?1",
            params![input.course_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM learning_sessions WHERE course_id = ?1",
            params![input.course_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM source_videos WHERE course_id = ?1",
            params![input.course_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE learning_plans SET is_active = 0 WHERE course_id = ?1",
            params![input.course_id],
        )
        .map_err(|e| e.to_string())?;

        let next_ver: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(version), 0) + 1 FROM learning_plans WHERE course_id = ?1",
                params![input.course_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;

        let derived_repair_short = derive_short_course_title(input.title.trim());
        let repair_short_title = input
            .short_title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case(input.title.trim()))
            .map(|s| s.to_string())
            .or(Some(derived_repair_short));
        let repair_exam_min = input.exam_duration_minutes.min(180);

        tx.execute(
            "UPDATE courses
             SET title = ?1,
                 short_title = COALESCE(?2, short_title),
                 channel_name = ?3,
                 thumbnail_url = ?4,
                 status = 'active',
                 total_duration_sec = ?5,
                 metadata_verification_state = 'verified',
                 metadata_provider = ?6,
                 metadata_verified_at_utc = ?7,
                 integrity_status = 'ok',
                 integrity_reason = NULL,
                 scheduling_mode = ?8,
                 plan_version = ?9,
                 exam_duration_minutes = ?10,
                 updated_at_utc = ?11
             WHERE id = ?12",
            params![
                input.title.trim(),
                repair_short_title,
                input.channel_name,
                input.thumbnail_url,
                input.total_duration_sec as i64,
                input.metadata_provider,
                input.metadata_verified_at_utc,
                input.scheduling_mode,
                next_ver,
                repair_exam_min as i64,
                input.updated_at_utc,
                input.course_id
            ],
        )
        .map_err(|e| format!("Failed updating repaired course: {e}"))?;

        for v in &input.videos {
            let chapters_json = v
                .chapters
                .as_ref()
                .map(|c| serde_json::to_string(c).unwrap_or_else(|_| "[]".to_string()));
            tx.execute(
                "INSERT INTO source_videos (id, course_id, order_index, video_id, title, channel_name, duration_sec, thumbnail_url, availability, chapters_json, duration_source, is_live_or_unbounded)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    v.id,
                    input.course_id,
                    v.order_index as i64,
                    v.video_id,
                    v.title,
                    v.channel_name,
                    v.duration_sec as i64,
                    v.thumbnail_url,
                    v.availability,
                    chapters_json,
                    v.duration_source,
                    if v.is_live_or_unbounded { 1 } else { 0 }
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        let weekdays_json =
            serde_json::to_string(&input.selected_weekdays).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local, is_active, created_at_utc, scheduling_mode, config_hash, exam_duration_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?14, ?15)",
            params![
                input.plan_id,
                input.course_id,
                next_ver,
                input.segmentation_mode,
                input.daily_minutes as i64,
                input.start_date_local,
                input.estimated_completion_date_local,
                weekdays_json,
                input.preferred_time_local,
                input.timezone_id,
                input.target_completion_date_local,
                input.updated_at_utc,
                input.scheduling_mode,
                input.config_hash,
                repair_exam_min as i64
            ],
        )
        .map_err(|e| e.to_string())?;

        for sess in &input.sessions {
            insert_session_with_segments_tx(&tx, &input.course_id, &input.plan_id, sess)?;
        }

        tx.commit().map_err(|e| format!("Failed committing repair: {e}"))?;
        load_course_aggregate_conn(&conn, &input.course_id)
    }

    pub fn list_progression_outbox(&self) -> Result<Vec<ProgressionOutboxItemDto>, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, course_id, session_id, event_id, xp_eligible_minutes, event_kind, assessment_id, score_percent, status, reason, created_at_utc, updated_at_utc
                 FROM progression_outbox
                 ORDER BY created_at_utc ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProgressionOutboxItemDto {
                    id: r.get(0)?,
                    course_id: r.get(1)?,
                    session_id: r.get(2)?,
                    event_id: r.get(3)?,
                    xp_eligible_minutes: r.get::<_, i64>(4)?.max(0) as u32,
                    event_kind: r.get(5)?,
                    assessment_id: r.get(6)?,
                    score_percent: r.get::<_, Option<i64>>(7)?.map(|v| v.clamp(0, 100) as u32),
                    status: r.get(8)?,
                    reason: r.get(9)?,
                    created_at_utc: r.get(10)?,
                    updated_at_utc: r.get(11)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(rows)
    }

    pub fn mark_progression_outbox_applied(
        &self,
        event_id: &str,
        updated_at_utc: &str,
    ) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        conn.execute(
            "UPDATE progression_outbox
             SET status = 'applied', updated_at_utc = ?1
             WHERE event_id = ?2 AND status = 'pending'",
            params![updated_at_utc, event_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn update_course_meta_or_status(
        &self,
        course_id: &str,
        title: Option<&str>,
        short_title: Option<&str>,
        status: Option<&str>,
        updated_at_utc: &str,
    ) -> Result<LearningCourseAggregateDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        if let Some(new_title) = title {
            let trimmed = new_title.trim();
            if trimmed.is_empty() {
                return Err("Course title cannot be empty.".to_string());
            }
            tx.execute(
                "UPDATE courses SET title = ?1, updated_at_utc = ?2 WHERE id = ?3",
                params![trimmed, updated_at_utc, course_id],
            )
            .map_err(|e| e.to_string())?;
        }

        if let Some(new_short) = short_title {
            let cleaned = new_short.trim();
            let val: Option<&str> = if cleaned.is_empty() { None } else { Some(cleaned) };
            tx.execute(
                "UPDATE courses SET short_title = ?1, updated_at_utc = ?2 WHERE id = ?3",
                params![val, updated_at_utc, course_id],
            )
            .map_err(|e| e.to_string())?;
        }

        if let Some(new_status) = status {
            if !matches!(new_status, "active" | "paused" | "completed" | "archived") {
                return Err("Unsupported course status.".to_string());
            }
            if new_status == "active" {
                let previous: String = tx.query_row("SELECT status FROM courses WHERE id=?1", params![course_id], |r| r.get(0)).map_err(|e| e.to_string())?;
                if previous != "active" {
                    let reservations = {
                        let mut stmt = tx.prepare("SELECT id, scheduled_start_utc, scheduled_end_utc, reserved_end_utc, exam_duration_sec FROM learning_sessions WHERE course_id=?1 AND state!='completed'").map_err(|e| e.to_string())?;
                        let rows = stmt.query_map(params![course_id], |r| Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,Option<String>>(3)?,r.get::<_,i64>(4)?))).map_err(|e| e.to_string())?;
                        rows.collect::<Result<Vec<_>,_>>().map_err(|e| e.to_string())?
                    };
                    // Set active inside the transaction so same-course collisions are checked too.
                    tx.execute("UPDATE courses SET status='active' WHERE id=?1", params![course_id]).map_err(|e| e.to_string())?;
                    for (id,start,end,reserved,exam) in reservations {
                        ensure_learning_slot_available(&tx,&start,&end,reserved.as_deref(),exam.max(0) as u64,Some(&id))?;
                    }
                }
            }
            tx.execute(
                "UPDATE courses SET status = ?1, updated_at_utc = ?2 WHERE id = ?3",
                params![new_status, updated_at_utc, course_id],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;
        load_course_aggregate_conn(&conn, course_id)
    }

    pub fn update_session_state(
        &self,
        session_id: &str,
        new_state: &str,
        updated_at_utc: &str,
    ) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if !matches!(
            new_state,
            "upcoming"
                | "ready"
                | "in_progress"
                | "content_complete"
                | "exam_ready"
                | "exam_active"
                | "incomplete_coverage"
                | "missed"
                | "paused"
                | "rescheduled"
        ) {
            return Err("Invalid manual session state transition.".to_string());
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let existing: String = tx
            .query_row(
                "SELECT state FROM learning_sessions WHERE id = ?1",
                params![session_id],
                |r| r.get(0),
            )
            .map_err(|_| "Session not found.".to_string())?;
        if existing == "completed" {
            return Err("Completed sessions cannot be reverted.".to_string());
        }
        tx.execute(
            "UPDATE learning_sessions SET state = ?1 WHERE id = ?2",
            params![new_state, session_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE courses SET updated_at_utc = ?1 WHERE id = (SELECT course_id FROM learning_sessions WHERE id = ?2)",
            params![updated_at_utc, session_id],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn regenerate_future_sessions(
        &self,
        input: RegenerateFuturePlanInput,
    ) -> Result<LearningCourseAggregateDto, String> {
        self.regenerate_future_sessions_inner(input, true)
    }

    pub(crate) fn regenerate_future_sessions_inner(
        &self,
        input: RegenerateFuturePlanInput,
        enforce_min_30m: bool,
    ) -> Result<LearningCourseAggregateDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if input.selected_weekdays.is_empty() {
            return Err("Select at least one weekday.".to_string());
        }
        if enforce_min_30m && input.daily_minutes < MIN_ORDINARY_DAILY_MINUTES {
            return Err(format!(
                "Ordinary daily learning commitments must be at least {MIN_ORDINARY_DAILY_MINUTES} minutes."
            ));
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        // Update active plan & delete ONLY untouched/uncompleted future sessions cleanly
        // (preserving completed history & valid active coverage).
        let mut preserved_active_ids: Vec<String> = Vec::new();
        {
            let mut stmt = tx
                .prepare(
                    "SELECT id FROM learning_sessions
                     WHERE course_id = ?1 AND state IN ('completed', 'content_complete', 'exam_ready', 'exam_active')",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![input.course_id], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            for r in rows {
                preserved_active_ids.push(r.map_err(|e| e.to_string())?);
            }
        }

        let next_ver: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(version), 0) + 1 FROM learning_plans WHERE course_id = ?1",
                params![input.course_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;

        tx.execute(
            "UPDATE learning_plans SET is_active = 0 WHERE course_id = ?1",
            params![input.course_id],
        )
        .map_err(|e| e.to_string())?;

        let weekdays_json =
            serde_json::to_string(&input.selected_weekdays).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local, is_active, created_at_utc, scheduling_mode, config_hash, exam_duration_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?14, ?15)",
            params![
                input.plan_id,
                input.course_id,
                next_ver,
                input.segmentation_mode,
                input.daily_minutes as i64,
                input.start_date_local,
                input.estimated_completion_date_local,
                weekdays_json,
                input.preferred_time_local,
                input.timezone_id,
                input.target_completion_date_local,
                input.updated_at_utc,
                input.scheduling_mode,
                input.config_hash,
                input.exam_duration_minutes.min(180) as i64
            ],
        )
        .map_err(|e| e.to_string())?;

        // Delete ONLY non-preserved sessions cleanly while preserving completed/content_complete/exam history
        tx.execute(
            "DELETE FROM learning_sessions
             WHERE course_id = ?1
               AND state NOT IN ('completed', 'content_complete', 'exam_ready', 'exam_active')",
            params![input.course_id],
        )
        .map_err(|e| e.to_string())?;

        for sess in &input.future_sessions {
            insert_session_with_segments_tx(&tx, &input.course_id, &input.plan_id, sess)?;
        }

        tx.execute(
            "UPDATE courses
             SET scheduling_mode = ?1, plan_version = ?2, exam_duration_minutes = ?3, updated_at_utc = ?4
             WHERE id = ?5",
            params![
                input.scheduling_mode,
                next_ver,
                input.exam_duration_minutes.min(180) as i64,
                input.updated_at_utc,
                input.course_id
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        load_course_aggregate_conn(&conn, &input.course_id)
    }

    pub fn delete_course_atomic(&self, course_id: &str) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let deleted = tx
            .execute("DELETE FROM courses WHERE id = ?1", params![course_id])
            .map_err(|e| format!("Failed deleting course: {e}"))?;
        if deleted == 0 {
            return Err("Course not found.".to_string());
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn upsert_course_content_ref(
        &self,
        input: UpsertNoteInput,
    ) -> Result<LearningContentReferenceDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if input.content_text.trim().is_empty() && input.title.trim().is_empty() {
            return Err("Note title or text cannot be empty.".to_string());
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT INTO course_content_refs (id, course_id, session_id, ref_type, title, body, timestamp_sec, created_at_utc, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               body = excluded.body,
               timestamp_sec = excluded.timestamp_sec,
               updated_at_utc = excluded.updated_at_utc",
            params![
                input.id,
                input.course_id,
                input.session_id,
                input.source_kind,
                input.title.trim(),
                input.content_text.trim(),
                input.anchor_sec.map(|v| v as i64),
                input.now_utc
            ],
        )
        .map_err(|e| format!("Failed saving study note: {e}"))?;

        tx.commit().map_err(|e| e.to_string())?;

        Ok(LearningContentReferenceDto {
            id: input.id,
            course_id: input.course_id,
            session_id: input.session_id,
            source_kind: input.source_kind,
            title: input.title.trim().to_string(),
            content_text: input.content_text.trim().to_string(),
            anchor_sec: input.anchor_sec,
            created_at_utc: input.now_utc,
        })
    }

    pub fn delete_course_content_ref(&self, note_id: &str) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        conn.execute("DELETE FROM course_content_refs WHERE id = ?1", params![note_id])
            .map_err(|e| format!("Failed deleting study note: {e}"))?;
        Ok(())
    }

    pub fn get_tutor_revision(&self, session_id: &str) -> Result<String,String> {
        let _guard=self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn=self.open_conn()?;
        let value:Option<String>=conn.query_row("SELECT state_json FROM tutor_revision WHERE session_id=?1",params![session_id],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
        Ok(value.unwrap_or_else(||"[]".to_string()))
    }
    pub fn save_tutor_revision(&self, session_id: &str, state_json: &str) -> Result<(),String> {
        if state_json.len()>131072 {return Err("Tutor revision state exceeds the storage limit.".into());}
        let value:serde_json::Value=serde_json::from_str(state_json).map_err(|_|"Invalid tutor revision JSON")?;
        let items=value.as_array().ok_or("Tutor revision must be an array")?;
        if items.len()>1000 {return Err("Too many revision topics.".into());}
        let mut ids=std::collections::HashSet::new();
        for item in items {
            let topic=item.get("topicId").and_then(|v|v.as_str()).ok_or("Invalid topic ID")?;
            let attempted=item.get("attempted").and_then(|v|v.as_u64()).ok_or("Invalid attempt count")?;
            let correct=item.get("correct").and_then(|v|v.as_u64()).ok_or("Invalid correct count")?;
            let reviewed=item.get("lastReviewedUtc").and_then(|v|v.as_str()).ok_or("Invalid review timestamp")?;
            if topic.is_empty()||topic.len()>320||!ids.insert(topic)||correct>attempted||attempted>1000000||reviewed.len()>40 {
                return Err("Invalid tutor revision record.".into());
            }
        }
        let _guard=self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn=self.open_conn()?;
        conn.execute("INSERT INTO tutor_revision(session_id,state_json,updated_at_utc) VALUES (?1,?2,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(session_id) DO UPDATE SET state_json=excluded.state_json,updated_at_utc=excluded.updated_at_utc",params![session_id,state_json]).map_err(|e|e.to_string())?;
        Ok(())
    }

    pub fn get_today_learning_overview(
        &self,
        today_local_date: &str,
        recent_7_dates: &[String],
    ) -> Result<TodayLearningOverviewDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        audit_existing_courses_conn(&conn)?;
        reconcile_overdue_sessions(&conn, today_local_date)?;

        let repair_required_count: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM courses WHERE integrity_status = 'repair_required'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|e| e.to_string())?
            .max(0) as u32;

        let active_courses_count: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM courses WHERE status = 'active' AND integrity_status = 'ok'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|e| e.to_string())?
            .max(0) as u32;

        let completed_courses_count: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM courses WHERE status = 'completed'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|e| e.to_string())?
            .max(0) as u32;

        let completed_sessions_count: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM learning_sessions WHERE state = 'completed'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|e| e.to_string())?
            .max(0) as u32;

        let total_verified_learning_sec: u64 = conn
            .query_row(
                "SELECT COALESCE(SUM(verified_coverage_sec), 0) FROM learning_sessions",
                [],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|e| e.to_string())?
            .max(0) as u64;

        // Gather at most ONE actionable non-completed session per active course, plus any completed today.
        let mut raw_stmt = conn
            .prepare(
                "SELECT s.course_id, c.title, c.short_title, s.id, s.session_number,
                        (SELECT COUNT(*) FROM learning_sessions s2 WHERE s2.course_id = s.course_id AND s2.plan_id = s.plan_id),
                        s.title, s.scheduled_start_utc, s.scheduled_end_utc, s.reserved_end_utc,
                        s.target_quota_sec, s.total_duration_sec, s.exam_duration_sec,
                        s.unique_covered_sec, s.assessment_status, s.state, s.scheduled_date_local
                 FROM learning_sessions s
                 JOIN courses c ON c.id = s.course_id
                 WHERE c.status = 'active' AND c.integrity_status = 'ok'
                   AND (
                     s.scheduled_date_local = ?1
                     OR s.state IN ('in_progress', 'content_complete', 'ready', 'exam_ready', 'exam_active')
                   )
                 ORDER BY
                   CASE s.state
                     WHEN 'exam_active' THEN 0
                     WHEN 'exam_ready' THEN 1
                     WHEN 'content_complete' THEN 2
                     WHEN 'in_progress' THEN 3
                     WHEN 'ready' THEN 4
                     WHEN 'missed' THEN 5
                     WHEN 'upcoming' THEN 6
                     WHEN 'completed' THEN 7
                     ELSE 8
                   END ASC,
                   s.scheduled_start_utc ASC,
                   s.session_number ASC",
            )
            .map_err(|e| e.to_string())?;

        let mut raw_rows: Vec<(TodayScheduledSessionSummaryDto, String)> = raw_stmt
            .query_map(params![today_local_date], |r| {
                let quota_sec = r.get::<_, i64>(10)?.max(0) as u64;
                let fallback_dur = r.get::<_, i64>(11)?.max(60) as u64;
                let dur_sec = if quota_sec > 0 { quota_sec } else { fallback_dur };
                let exam_sec = r.get::<_, i64>(12)?.max(0) as u64;
                let sched_date: String = r.get(16)?;
                Ok((
                    TodayScheduledSessionSummaryDto {
                        course_id: r.get(0)?,
                        course_title: r.get(1)?,
                        course_short_title: r.get(2)?,
                        session_id: r.get(3)?,
                        session_number: r.get::<_, i64>(4)? as u32,
                        total_sessions: r.get::<_, i64>(5)? as u32,
                        session_title: r.get(6)?,
                        scheduled_start_utc: r.get(7)?,
                        scheduled_end_utc: r.get(8)?,
                        reserved_end_utc: r.get(9)?,
                        duration_minutes: ((dur_sec + 59) / 60) as u32,
                        exam_duration_minutes: ((exam_sec + 59) / 60) as u32,
                        unique_covered_sec: r.get::<_, i64>(13)?.max(0) as u64,
                        target_quota_sec: dur_sec,
                        assessment_status: r.get(14)?,
                        state: r.get(15)?,
                    },
                    sched_date,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

    // Fallback: take earliest actionable session per course, skipping future-dated/same-day untouched next session when another session already completed today
    let mut completed_today_courses = std::collections::HashSet::<String>::new();
    for (item, sched_date) in &raw_rows {
        if item.state == "completed" && sched_date == today_local_date {
            completed_today_courses.insert(item.course_id.clone());
        }
    }
    let mut seen_actionable_course = std::collections::HashSet::<String>::new();
    let mut today_sessions: Vec<TodayScheduledSessionSummaryDto> = Vec::new();
    for (item, sched_date) in raw_rows.drain(..) {
        if item.state == "completed" {
            if sched_date == today_local_date {
                today_sessions.push(item);
            }
            continue;
        }
        let actively_resumed = matches!(
            item.state.as_str(),
            "in_progress" | "content_complete" | "exam_ready" | "exam_active"
        );
        if completed_today_courses.contains(&item.course_id) && !actively_resumed {
            continue;
        }
        if seen_actionable_course.insert(item.course_id.clone()) {
            today_sessions.push(item);
        }
    }
        today_sessions.sort_by(|a, b| {
            a.scheduled_start_utc
                .cmp(&b.scheduled_start_utc)
                .then_with(|| a.session_number.cmp(&b.session_number))
        });

        // Pick hero next session cleanly (prioritize exam_active -> exam_ready -> content_complete -> in_progress -> ready -> missed -> upcoming)
        let next_pick: Option<(
            String,
            String,
            Option<String>,
            Option<String>,
            String,
            String,
            u32,
            u32,
            String,
            u64,
            u64,
            String,
        )> = conn
            .query_row(
                "SELECT c.id, c.title, c.short_title, c.thumbnail_url, s.id, s.title, s.session_number,
                        (SELECT COUNT(*) FROM learning_sessions s2 WHERE s2.course_id = c.id AND s2.plan_id = s.plan_id),
                        s.scheduled_date_local,
                        CASE WHEN s.target_quota_sec > 0 THEN s.target_quota_sec ELSE s.total_duration_sec END,
                        s.unique_covered_sec,
                        s.assessment_status
                 FROM learning_sessions s
                 JOIN courses c ON c.id = s.course_id
                 WHERE c.status = 'active' AND c.integrity_status = 'ok' AND s.state != 'completed'
                   AND NOT (
                     s.scheduled_date_local = ?1
                     AND s.state IN ('upcoming', 'ready')
                     AND EXISTS (
                       SELECT 1 FROM learning_sessions s_done
                       WHERE s_done.course_id = c.id
                         AND s_done.scheduled_date_local = ?1
                         AND s_done.state = 'completed'
                     )
                   )
                 ORDER BY CASE s.state
                   WHEN 'exam_active' THEN 0
                   WHEN 'exam_ready' THEN 1
                   WHEN 'content_complete' THEN 2
                   WHEN 'in_progress' THEN 3
                   WHEN 'ready' THEN 4
                   WHEN 'missed' THEN 5
                   WHEN 'upcoming' THEN 6
                   ELSE 7
                 END,
                 s.scheduled_date_local ASC, s.session_number ASC
                 LIMIT 1",
                params![today_local_date],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get::<_, i64>(6)? as u32,
                        r.get::<_, i64>(7)? as u32,
                        r.get(8)?,
                        r.get::<_, i64>(9)?.max(0) as u64,
                        r.get::<_, i64>(10)?.max(0) as u64,
                        r.get(11)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let mut weekly_map = BTreeMap::<String, u64>::new();
        for d in recent_7_dates {
            weekly_map.insert(d.clone(), 0);
        }
        let mut w_stmt = conn
            .prepare("SELECT substr(recorded_at_utc, 1, 10) AS day_iso, SUM(end_sec - start_sec) FROM watched_intervals GROUP BY day_iso")
            .map_err(|e| e.to_string())?;
        let w_rows = w_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in w_rows {
            if let Ok((day, sec)) = row {
                if let Some(entry) = weekly_map.get_mut(&day) {
                    *entry += sec.round().max(0.0) as u64;
                }
            }
        }
        let weekly_activity_minutes = recent_7_dates
            .iter()
            .map(|d| WeeklyActivityPointDto {
                date_local: d.clone(),
                minutes: ((weekly_map.get(d).copied().unwrap_or(0) + 59) / 60) as u32,
            })
            .collect();

        if let Some((
            c_id,
            c_title,
            c_short,
            c_thumb,
            s_id,
            s_title,
            s_num,
            total_sess,
            sched_date,
            sess_dur,
            sess_cov,
            assess_status,
        )) = next_pick
        {
            let preferred_time: String = conn
                .query_row(
                    "SELECT preferred_time_local FROM learning_plans WHERE course_id = ?1 AND is_active = 1 LIMIT 1",
                    params![c_id],
                    |r| r.get(0),
                )
                .unwrap_or_else(|_| "19:30".to_string());

            let course_agg = load_course_aggregate_conn(&conn, &c_id)?;
            let authoritative_resume_pos: Option<f64> = course_agg
                .checkpoints
                .get(&s_id)
                .map(|cp| cp.position_sec)
                .or_else(|| {
                    course_agg
                        .sessions
                        .iter()
                        .find(|s| s.id == s_id)
                        .and_then(|s| s.segments.first().map(|seg| seg.start_sec as f64))
                });

            let notes_count: u32 = course_agg.notes.len() as u32;

            Ok(TodayLearningOverviewDto {
                has_active_courses: active_courses_count > 0,
                repair_required_count,
                next_course_id: Some(c_id),
                next_course_title: Some(c_title),
                next_course_short_title: c_short,
                next_course_thumbnail: c_thumb,
                next_session_id: Some(s_id),
                next_session_title: Some(s_title),
                next_session_number: Some(s_num),
                total_sessions: Some(total_sess),
                scheduled_time_label: Some(preferred_time),
                scheduled_date_local: Some(sched_date),
                remaining_duration_sec: Some(sess_dur.saturating_sub(sess_cov)),
                course_progress_percent: Some(course_agg.completion_percent),
                resume_position_sec: authoritative_resume_pos,
                notes_count: Some(notes_count),
                next_assessment_status: Some(assess_status),
                today_sessions,
                stats: LearningStatsSummaryDto {
                    total_verified_learning_sec,
                    completed_sessions_count,
                    active_courses_count,
                    completed_courses_count,
                    weekly_activity_minutes,
                },
            })
        } else {
            Ok(TodayLearningOverviewDto {
                has_active_courses: active_courses_count > 0,
                repair_required_count,
                next_course_id: None,
                next_course_title: None,
                next_course_short_title: None,
                next_course_thumbnail: None,
                next_session_id: None,
                next_session_title: None,
                next_session_number: None,
                total_sessions: None,
                scheduled_time_label: None,
                scheduled_date_local: None,
                remaining_duration_sec: None,
                course_progress_percent: None,
                resume_position_sec: None,
                notes_count: None,
                next_assessment_status: None,
                today_sessions,
                stats: LearningStatsSummaryDto {
                    total_verified_learning_sec,
                    completed_sessions_count,
                    active_courses_count,
                    completed_courses_count,
                    weekly_activity_minutes,
                },
            })
        }
    }

    pub fn recover_session_boundary_gap(
        &self,
        course_id: &str,
        session_id: &str,
        now_utc: &str,
    ) -> Result<BoundaryRecoveryResult, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let mut summary = recompute_session_coverage_tx(&conn, session_id)?;

        let segs: Vec<(String, String, String, f64, f64)> = {
            let mut seg_stmt = conn
                .prepare(
                    "SELECT id, source_video_id, video_id, start_sec, end_sec
                     FROM learning_session_segments
                     WHERE session_id = ?1
                     ORDER BY order_index ASC",
                )
                .map_err(|e| e.to_string())?;
            let mapped = seg_stmt
                .query_map(params![session_id], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get::<_, i64>(3)? as f64,
                        r.get::<_, i64>(4)? as f64,
                    ))
                })
                .map_err(|e| e.to_string())?;
            mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
        };

        if segs.is_empty() {
            return Err("Session has no playable segments.".to_string());
        }
        let last_end_sec = segs.last().map(|s| s.4.round() as u64).unwrap_or(0);

        if summary.eligible_for_completion {
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute(
                "UPDATE learning_sessions
                 SET state = CASE
                   WHEN state IN ('upcoming', 'ready', 'in_progress', 'missed') THEN 'content_complete'
                   ELSE state
                 END,
                 unique_covered_sec = ?1,
                 verified_coverage_sec = ?1,
                 coverage_percent = ?2
                 WHERE id = ?3",
                params![
                    summary.unique_covered_sec as i64,
                    summary.coverage_percent as i64,
                    session_id
                ],
            )
            .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
            let last = segs.last().unwrap();
            return Ok(BoundaryRecoveryResult {
                mode: "eligible_for_content_complete".to_string(),
                resume_target_sec: (last.4 - 1.0).max(last.3),
                segment_id: last.0.clone(),
                video_id: last.2.clone(),
                missing_sec: 0,
                adaptive_end_sec: last_end_sec,
                message: "Session watching goal is complete.".to_string(),
            });
        }

        for (seg_id, sv_id, vid_id, s_start, s_end) in &segs {
            let mut iv_stmt = conn
                .prepare("SELECT start_sec, end_sec FROM watched_intervals WHERE session_id = ?1 AND segment_id = ?2")
                .map_err(|e| e.to_string())?;
            let raw_w: Vec<(f64, f64)> = iv_stmt
                .query_map(params![session_id, seg_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;

            let mut sk_stmt = conn
                .prepare("SELECT start_sec, end_sec FROM skipped_intervals WHERE session_id = ?1 AND source_video_id = ?2")
                .map_err(|e| e.to_string())?;
            let raw_sk: Vec<(f64, f64)> = sk_stmt
                .query_map(params![session_id, sv_id], |r| {
                    Ok((r.get::<_, i64>(0)? as f64, r.get::<_, i64>(1)? as f64))
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;

            let covered_or_skipped = merge_intervals_rust(
                raw_w.into_iter().chain(raw_sk.into_iter()).collect(),
                *s_start,
                *s_end,
            );
            let missing_spans = subtract_intervals_rust(vec![(*s_start, *s_end)], &covered_or_skipped);
            if let Some((gap_s, gap_e)) = missing_spans.into_iter().find(|(a, b)| b - a > 0.5) {
                let mut target_sec = (gap_s - 2.0).max(*s_start);
                if target_sec >= gap_e {
                    target_sec = gap_s.max(*s_start);
                }
                if (*s_end - target_sec) < 3.0 {
                    target_sec = (*s_end - 4.0).max(*s_start);
                }
                let gap_len = ((gap_e - gap_s).ceil() as u64).max(1);
                return Ok(BoundaryRecoveryResult {
                    mode: "seek_internal_gap".to_string(),
                    resume_target_sec: (target_sec * 10.0).floor() / 10.0,
                    segment_id: seg_id.clone(),
                    video_id: vid_id.clone(),
                    missing_sec: summary.missing_sec.max(gap_len),
                    adaptive_end_sec: last_end_sec,
                    message: format!(
                        "Resuming at {} to cover remaining {}s before completing this session.",
                        format_hms_clock(target_sec.floor() as u64),
                        summary.missing_sec.max(gap_len)
                    ),
                });
            }
        }

        // All current segments covered/skipped, yet quota still unmet -> extend adaptive boundary!
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let new_end = extend_adaptive_session_segments_tx(&tx, course_id, session_id)?;
        reconcile_future_sessions_after_adaptive_shift_tx(&tx, course_id, session_id, now_utc)?;
        tx.commit().map_err(|e| e.to_string())?;
        summary = recompute_session_coverage_tx(&conn, session_id)?;
        let last = segs.last().unwrap();
        let target_sec = (last.4 - 2.0).max(last.3);
        Ok(BoundaryRecoveryResult {
            mode: "extended_boundary".to_string(),
            resume_target_sec: target_sec,
            segment_id: last.0.clone(),
            video_id: last.2.clone(),
            missing_sec: summary.missing_sec.max(1),
            adaptive_end_sec: new_end.max(last_end_sec),
            message: format!(
                "Extended session boundary to {} so remaining study time can finish cleanly.",
                format_hms_clock(new_end.max(last_end_sec))
            ),
        })
    }

    pub fn preview_legacy_short_plan_upgrade(
        &self,
        course_id: &str,
        today_local_date: &str,
    ) -> Result<LegacyShortPlanUpgradePreviewDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        let agg = load_course_aggregate_conn(&conn, course_id)?;
        let proposed_daily_minutes = MIN_ORDINARY_DAILY_MINUTES.max(30);
        let preserved_count = agg
            .sessions
            .iter()
            .filter(|s| {
                matches!(
                    s.state.as_str(),
                    "completed" | "content_complete" | "exam_ready" | "exam_active"
                )
            })
            .count() as u32;

        let remaining_source_sec = compute_remaining_source_seconds(&agg);
        let chunk_sec = (proposed_daily_minutes as u64) * 60;
        let est_remaining = if remaining_source_sec == 0 {
            0
        } else {
            ((remaining_source_sec + chunk_sec - 1) / chunk_sec) as u32
        };

        let first_date = if agg
            .sessions
            .iter()
            .any(|s| s.state == "completed" && s.scheduled_date_local == today_local_date)
        {
            add_days_ymd(today_local_date, 1).unwrap_or_else(|| today_local_date.to_string())
        } else {
            today_local_date.to_string()
        };

        let dates = generate_scheduled_dates_rust(
            &first_date,
            &agg.selected_weekdays,
            est_remaining.max(1) as usize,
        );
        let updated_completion_date_local = dates.last().cloned().unwrap_or(first_date);

        let (conflict_count, conflict_summary) = detect_preferred_time_conflicts_conn(
            &conn,
            course_id,
            &agg.preferred_start_time_local,
            proposed_daily_minutes + agg.exam_duration_minutes,
        )?;

        Ok(LegacyShortPlanUpgradePreviewDto {
            course_id: agg.id,
            course_title: agg.short_title.unwrap_or(agg.title),
            current_daily_minutes: agg.daily_target_minutes,
            proposed_daily_minutes,
            remaining_source_sec,
            completed_sessions_preserved: preserved_count,
            estimated_remaining_sessions: est_remaining,
            updated_completion_date_local,
            exam_duration_minutes: agg.exam_duration_minutes,
            conflict_count,
            conflict_summary,
        })
    }

    pub fn apply_legacy_short_plan_upgrade(
        &self,
        course_id: &str,
        today_local_date: &str,
        preferred_time_local: Option<String>,
        updated_at_utc: &str,
    ) -> Result<LearningCourseAggregateDto, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let mut conn = self.open_conn()?;
        let agg = load_course_aggregate_conn(&conn, course_id)?;
        let target_daily = MIN_ORDINARY_DAILY_MINUTES.max(30);
        let chunk_sec = (target_daily as u64) * 60;
        let exam_min = agg.exam_duration_minutes.clamp(15, 180);
        let pref_time = preferred_time_local
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| agg.preferred_start_time_local.clone());

        let preserved_sessions: Vec<&ScheduledLearningSessionDto> = agg
            .sessions
            .iter()
            .filter(|s| {
                matches!(
                    s.state.as_str(),
                    "completed" | "content_complete" | "exam_ready" | "exam_active"
                )
            })
            .collect();

        // Determine contiguous cursor right after last preserved segment (or beginning of available videos)
        let mut avail_videos: Vec<&SourceVideoDto> = agg
            .videos
            .iter()
            .filter(|v| v.availability == "available" && !v.is_live_or_unbounded && v.duration_sec > 0)
            .collect();
        avail_videos.sort_by_key(|v| v.order_index);
        if avail_videos.is_empty() {
            return Err("No playable source videos available to rebuild this plan.".to_string());
        }

        let (mut cur_vid_idx, mut cur_sec) = if let Some(last_pres) = preserved_sessions.last() {
            if let Some(last_seg) = last_pres.segments.last() {
                if let Some(v_pos) = avail_videos.iter().position(|v| v.id == last_seg.source_video_id) {
                    if last_seg.end_sec >= avail_videos[v_pos].duration_sec {
                        (v_pos + 1, 0u64)
                    } else {
                        (v_pos, last_seg.end_sec)
                    }
                } else {
                    (0, 0)
                }
            } else {
                (0, 0)
            }
        } else {
            (0, 0)
        };

        let mut chunks: Vec<Vec<(String, String, String, u64, u64)>> = Vec::new();
        while cur_vid_idx < avail_videos.len() {
            let mut rem = chunk_sec;
            let mut segs = Vec::new();
            while rem > 0 && cur_vid_idx < avail_videos.len() {
                let vid = avail_videos[cur_vid_idx];
                let avail_in_vid = vid.duration_sec.saturating_sub(cur_sec);
                if avail_in_vid == 0 {
                    cur_vid_idx += 1;
                    cur_sec = 0;
                    continue;
                }
                let take = avail_in_vid.min(rem);
                segs.push((
                    vid.id.clone(),
                    vid.video_id.clone(),
                    vid.title.clone(),
                    cur_sec,
                    cur_sec + take,
                ));
                cur_sec += take;
                rem -= take;
                if cur_sec >= vid.duration_sec {
                    cur_vid_idx += 1;
                    cur_sec = 0;
                }
            }
            if !segs.is_empty() {
                chunks.push(segs);
            }
        }

        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let next_ver: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(version), 0) + 1 FROM learning_plans WHERE course_id = ?1",
                params![course_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let new_plan_id = format!("plan_{course_id}_v{next_ver}");

        let first_date = if preserved_sessions
            .iter()
            .any(|s| s.state == "completed" && s.scheduled_date_local == today_local_date)
        {
            add_days_ymd(today_local_date, 1).unwrap_or_else(|| today_local_date.to_string())
        } else {
            today_local_date.to_string()
        };
        let sched_dates = generate_scheduled_dates_rust(
            &first_date,
            &agg.selected_weekdays,
            chunks.len().max(1),
        );
        let est_comp_date = sched_dates.last().cloned().unwrap_or_else(|| first_date.clone());
        let weekdays_json =
            serde_json::to_string(&agg.selected_weekdays).map_err(|e| e.to_string())?;

        tx.execute(
            "UPDATE learning_plans SET is_active = 0 WHERE course_id = ?1",
            params![course_id],
        )
        .map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local, is_active, created_at_utc, scheduling_mode, config_hash, exam_duration_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?14, ?15)",
            params![
                new_plan_id,
                course_id,
                next_ver,
                "fixed_duration",
                target_daily as i64,
                first_date,
                est_comp_date,
                weekdays_json,
                pref_time,
                agg.timezone_id,
                agg.target_completion_date_local,
                updated_at_utc,
                agg.scheduling_mode,
                format!("cfg_upgrade_{next_ver}"),
                exam_min as i64
            ],
        )
        .map_err(|e| e.to_string())?;

        tx.execute(
            "DELETE FROM learning_sessions
             WHERE course_id = ?1
               AND state NOT IN ('completed', 'content_complete', 'exam_ready', 'exam_active')",
            params![course_id],
        )
        .map_err(|e| e.to_string())?;

        let start_num = preserved_sessions
            .iter()
            .map(|s| s.session_number)
            .max()
            .unwrap_or(0)
            + 1;

        for (idx, chunk) in chunks.into_iter().enumerate() {
            let s_num = start_num + idx as u32;
            let sched_date = sched_dates.get(idx).cloned().unwrap_or_else(|| est_comp_date.clone());
            let total_dur: u64 = chunk.iter().map(|c| c.4.saturating_sub(c.3)).sum();
            let first_start = chunk[0].3;
            let last_end = chunk[chunk.len() - 1].4;
            let title = format!(
                "Session {:02}: {}–{}",
                s_num,
                format_hms_clock(first_start),
                format_hms_clock(last_end)
            );
            let sess_id = format!("sess_{course_id}_v{next_ver}_{s_num}");
            let start_utc = format!("{sched_date}T{pref_time}:00Z");
            let end_utc = add_minutes_utc_clock(&sched_date, &pref_time, ((total_dur + 59) / 60) as u32);
            let res_end_utc = add_minutes_utc_clock(
                &sched_date,
                &pref_time,
                ((total_dur + 59) / 60) as u32 + exam_min,
            );
            let state = if idx == 0 && sched_date == today_local_date {
                "ready"
            } else {
                "upcoming"
            };
            let segments: Vec<PlannedSessionSegmentDto> = chunk
                .into_iter()
                .enumerate()
                .map(|(o_idx, (sv_id, vid_id, vid_title, s_s, s_e))| PlannedSessionSegmentDto {
                    id: format!("{sess_id}_seg_{o_idx}"),
                    order_index: o_idx as u32,
                    source_video_id: sv_id,
                    video_id: vid_id.clone(),
                    video_title: vid_title,
                    start_sec: s_s,
                    end_sec: s_e,
                    duration_sec: s_e.saturating_sub(s_s),
                    chapter_label: None,
                    source_position: serde_json::json!({
                        "kind": "video_seconds",
                        "videoId": vid_id,
                        "positionSec": s_s
                    }),
                })
                .collect();

            let sess_dto = ScheduledLearningSessionDto {
                id: sess_id,
                session_number: s_num,
                title,
                total_duration_sec: total_dur,
                segments,
                course_id: course_id.to_string(),
                plan_id: new_plan_id.clone(),
                scheduled_date_local: sched_date,
                scheduled_start_utc: start_utc,
                scheduled_end_utc: end_utc,
                reserved_end_utc: Some(res_end_utc),
                exam_duration_sec: (exam_min as u64) * 60,
                timezone_id: agg.timezone_id.clone(),
                state: state.to_string(),
                session_mode: "adaptive_daily".to_string(),
                cursor_start_sec: first_start,
                cursor_start_video_index: 0,
                target_quota_sec: total_dur,
                unique_covered_sec: 0,
                skipped_sec: 0,
                completed_at_utc: None,
                actual_elapsed_sec: 0,
                verified_coverage_sec: 0,
                coverage_percent: 0,
                assessment_status: "pending".to_string(),
                xp_pending_event_id: None,
            };
            insert_session_with_segments_tx(&tx, course_id, &new_plan_id, &sess_dto)?;
        }

        tx.execute(
            "UPDATE courses SET plan_version = ?1, policy_version = '2026.03.1.3', updated_at_utc = ?2 WHERE id = ?3",
            params![next_ver, updated_at_utc, course_id],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        load_course_aggregate_conn(&conn, course_id)
    }
}

fn validate_course_plan_invariants(
    title: &str,
    daily_minutes: u32,
    selected_weekdays: &[u8],
    verification_state: &str,
    total_duration_sec: u64,
    videos: &[SourceVideoDto],
    sessions: &[ScheduledLearningSessionDto],
    require_full_coverage: bool,
) -> Result<(String, String), String> {
    if title.trim().is_empty() {
        return Err("Course title cannot be empty.".to_string());
    }
    if daily_minutes == 0 {
        return Err("Daily study duration must be at least 1 minute.".to_string());
    }
    if selected_weekdays.is_empty() {
        return Err("Select at least one weekday for the learning schedule.".to_string());
    }
    if !matches!(verification_state, "verified" | "provisional") {
        return Err("Course duration must be verified before saving an active plan.".to_string());
    }
    if videos.is_empty() || sessions.is_empty() || total_duration_sec == 0 {
        return Err("Course must include at least one valid video and one scheduled session.".to_string());
    }

    let mut available_by_id = HashMap::<&str, u64>::new();
    let mut video_sum: u64 = 0;
    for v in videos {
        if v.availability == "available" {
            if v.is_live_or_unbounded {
                return Err(format!("Live stream \"{}\" cannot be scheduled as a finite course.", v.title));
            }
            if v.duration_sec == 0 {
                return Err(format!("Source video \"{}\" duration could not be verified (>0s required).", v.title));
            }
            available_by_id.insert(v.id.as_str(), v.duration_sec);
            video_sum += v.duration_sec;
        }
    }
    if available_by_id.is_empty() || video_sum == 0 {
        return Err("At least one playable video with verified duration is required.".to_string());
    }
    if video_sum != total_duration_sec {
        return Err(format!(
            "Total course duration ({total_duration_sec}s) does not match verified video sum ({video_sum}s)."
        ));
    }

    let mut ranges_by_source = HashMap::<String, Vec<(u64, u64)>>::new();
    let mut sessions_sum: u64 = 0;

    for sess in sessions {
        if sess.total_duration_sec == 0 || sess.segments.is_empty() {
            return Err(format!("Session {} must have positive duration and segments.", sess.session_number));
        }
        let mut seg_sum: u64 = 0;
        for seg in &sess.segments {
            if seg.end_sec <= seg.start_sec || seg.duration_sec != seg.end_sec - seg.start_sec {
                return Err(format!("Invalid segment bounds in session {}.", sess.session_number));
            }
            let max_dur = available_by_id
                .get(seg.source_video_id.as_str())
                .copied()
                .ok_or_else(|| format!("Segment in session {} references unknown source video.", sess.session_number))?;
            if seg.end_sec > max_dur {
                return Err(format!(
                    "Segment end {}s exceeds source video duration {}s.",
                    seg.end_sec, max_dur
                ));
            }
            seg_sum += seg.duration_sec;
            ranges_by_source
                .entry(seg.source_video_id.clone())
                .or_default()
                .push((seg.start_sec, seg.end_sec));
        }
        if seg_sum != sess.total_duration_sec {
            return Err(format!("Session {} duration disagrees with segment sum.", sess.session_number));
        }
        sessions_sum += sess.total_duration_sec;
    }

    if require_full_coverage {
        if sessions_sum > total_duration_sec || sessions_sum == 0 {
            return Err(format!(
                "Scheduled session duration ({sessions_sum}s) exceeds verified course length ({total_duration_sec}s)."
            ));
        }
        for (sv_id, ranges) in &mut ranges_by_source {
            ranges.sort_by_key(|r| r.0);
            let mut cursor = ranges[0].0;
            for &(s, e) in ranges.iter() {
                if s != cursor {
                    return Err(format!("Source video \"{sv_id}\" has overlapping or gapped segments at {cursor}s."));
                }
                cursor = e;
            }
            let expected_end = available_by_id[sv_id.as_str()];
            if cursor != expected_end {
                return Err(format!("Source video \"{sv_id}\" ends at {cursor}s instead of {expected_end}s."));
            }
        }
    }

    if verification_state == "provisional" {
        Ok(("unverified_draft".to_string(), "paused".to_string()))
    } else {
        Ok(("ok".to_string(), "active".to_string()))
    }
}

fn audit_existing_courses_conn(conn: &Connection) -> Result<(), String> {
    // 1. Ensure only ONE active session per course can hold 'in_progress'
    conn.execute_batch(
        "UPDATE learning_sessions
         SET state = 'upcoming'
         WHERE state = 'in_progress'
           AND id NOT IN (
             SELECT s_keep.id FROM (
               SELECT s1.id, s1.course_id
               FROM learning_sessions s1
               WHERE s1.state = 'in_progress'
                 AND s1.id = (
                   SELECT s2.id FROM learning_sessions s2
                   LEFT JOIN playback_checkpoints pc ON pc.session_id = s2.id
                   WHERE s2.course_id = s1.course_id AND s2.state = 'in_progress'
                   ORDER BY COALESCE(pc.updated_at_utc, '') DESC, s2.unique_covered_sec DESC, s2.session_number ASC
                   LIMIT 1
                 )
             ) AS s_keep
           );",
    )
    .map_err(|e| format!("Failed demoting duplicate in_progress sessions: {e}"))?;

    // 2. Clear false 'exam_ready'/'exam_active' or 'ready' assessment_status lacking a persisted verified assessment row
    conn.execute_batch(
        "UPDATE learning_sessions
         SET state = 'content_complete',
             assessment_status = 'insufficient_material'
         WHERE state IN ('exam_ready', 'exam_active')
           AND NOT EXISTS (
             SELECT 1 FROM assessments a
             WHERE a.session_id = learning_sessions.id
               AND a.grounding_verified = 1
               AND a.question_count >= 1
           );
         UPDATE learning_sessions
         SET assessment_status = 'pending'
         WHERE assessment_status IN ('ready', 'in_progress')
           AND state NOT IN ('completed', 'exam_ready', 'exam_active')
           AND NOT EXISTS (
             SELECT 1 FROM assessments a
             WHERE a.session_id = learning_sessions.id
               AND a.grounding_verified = 1
               AND a.question_count >= 1
           );",
    )
    .map_err(|e| format!("Failed repairing false exam_ready states: {e}"))?;

    // 3. Backfill missing or overly long short_title values on pre-existing courses
    {
        let mut st_stmt = conn
            .prepare(
                "SELECT id, title FROM courses
                 WHERE short_title IS NULL
                    OR trim(short_title) = ''
                    OR short_title = title
                    OR length(short_title) > 36",
            )
            .map_err(|e| e.to_string())?;
        let to_fix: Vec<(String, String)> = st_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        for (cid, raw_title) in to_fix {
            let derived = derive_short_course_title(&raw_title);
            conn.execute(
                "UPDATE courses SET short_title = ?1 WHERE id = ?2",
                params![derived, cid],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    // 4. Integrity check for corrupted/zero-duration metadata
    conn.execute(
        "UPDATE courses
         SET integrity_status = 'repair_required',
             metadata_verification_state = 'repair_required',
             integrity_reason = 'Course metadata or completion history failed validation and must be repaired.'
         WHERE integrity_status = 'ok'
           AND (
             total_duration_sec <= 1
             OR total_duration_sec != COALESCE((
                 SELECT SUM(sv.duration_sec)
                 FROM source_videos sv
                 WHERE sv.course_id = courses.id AND sv.availability = 'available'
             ), 0)
             OR NOT EXISTS (
                 SELECT 1 FROM learning_session_segments seg WHERE seg.course_id = courses.id
             )
             OR EXISTS (
                 SELECT 1 FROM learning_sessions ls
                 WHERE ls.course_id = courses.id
                   AND ls.state = 'completed'
                   AND (
                     CASE WHEN ls.target_quota_sec > 0 THEN ls.target_quota_sec ELSE ls.total_duration_sec END
                     - ls.unique_covered_sec
                   ) > MIN(2, (CASE WHEN ls.target_quota_sec > 0 THEN ls.target_quota_sec ELSE ls.total_duration_sec END) / 100)
             )
           )",
        [],
    )
    .map_err(|e| format!("Failed auditing existing courses: {e}"))?;
    Ok(())
}

fn reconcile_overdue_sessions(conn: &Connection, today_local_date: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE learning_sessions
         SET state = 'missed'
         WHERE scheduled_date_local < ?1
           AND state IN ('upcoming', 'ready')
           AND course_id IN (SELECT id FROM courses WHERE status = 'active')",
        params![today_local_date],
    )
    .map_err(|e| format!("Failed reconciling overdue sessions: {e}"))?;

    // Promote today's earliest upcoming session per active course to 'ready' if none is ready/in_progress
    conn.execute(
        "UPDATE learning_sessions
         SET state = 'ready'
         WHERE scheduled_date_local = ?1
           AND state = 'upcoming'
           AND id IN (
             SELECT s.id FROM learning_sessions s
             JOIN courses c ON c.id = s.course_id
             WHERE c.status = 'active'
               AND s.scheduled_date_local = ?1
               AND s.state = 'upcoming'
               AND NOT EXISTS (
                 SELECT 1 FROM learning_sessions s2
                 WHERE s2.course_id = s.course_id AND s2.state IN ('ready', 'in_progress', 'exam_ready', 'exam_active')
               )
             ORDER BY s.session_number ASC
           )",
        params![today_local_date],
    )
    .map_err(|e| format!("Failed promoting today's ready sessions: {e}"))?;

    Ok(())
}

fn merge_intervals_rust(raw: Vec<(f64, f64)>, clamp_start: f64, clamp_end: f64) -> Vec<(f64, f64)> {
    let mut cleaned: Vec<(f64, f64)> = raw
        .into_iter()
        .map(|(a, b)| (a.max(clamp_start).min(clamp_end), b.max(clamp_start).min(clamp_end)))
        .filter(|(a, b)| b > a)
        .collect();
    if cleaned.is_empty() {
        return vec![];
    }
    cleaned.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut merged = vec![cleaned[0]];
    for (s, e) in cleaned.into_iter().skip(1) {
        let last = merged.last_mut().unwrap();
        if s <= last.1 + 0.5 {
            last.1 = last.1.max(e);
        } else {
            merged.push((s, e));
        }
    }
    merged
}

fn subtract_intervals_rust(a: Vec<(f64, f64)>, b: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let ma = merge_intervals_rust(a, 0.0, f64::INFINITY);
    if ma.is_empty() || b.is_empty() {
        return ma;
    }
    let mut out = Vec::new();
    for (iv_s, iv_e) in ma {
        let mut cur = iv_s;
        for &(bs, be) in b {
            if be <= cur {
                continue;
            }
            if bs >= iv_e {
                break;
            }
            if bs > cur {
                out.push((cur, iv_e.min(bs)));
            }
            cur = cur.max(be);
            if cur >= iv_e {
                break;
            }
        }
        if cur < iv_e {
            out.push((cur, iv_e));
        }
    }
    out
}

pub(crate) fn ensure_daily_skip_budget_conn(
    conn: &Connection,
    course_id: &str,
    civil_date_local: &str,
    timezone_id: &str,
    now_utc: &str,
) -> Result<DailySkipBudgetDto, String> {
    conn.execute(
        "INSERT OR IGNORE INTO daily_skip_budgets (course_id, civil_date_local, timezone_id, limit_sec, used_sec, updated_at_utc)
         VALUES (?1, ?2, ?3, 600, 0, ?4)",
        params![course_id, civil_date_local, timezone_id, now_utc],
    )
    .map_err(|e| format!("Failed initializing daily skip budget: {e}"))?;

    conn.query_row(
        "SELECT course_id, civil_date_local, timezone_id, limit_sec, used_sec, updated_at_utc
         FROM daily_skip_budgets WHERE course_id = ?1 AND civil_date_local = ?2",
        params![course_id, civil_date_local],
        |r| {
            let limit = r.get::<_, i64>(3)?.max(0) as u64;
            let used = r.get::<_, i64>(4)?.max(0) as u64;
            Ok(DailySkipBudgetDto {
                course_id: r.get(0)?,
                civil_date_local: r.get(1)?,
                timezone_id: r.get(2)?,
                limit_sec: limit,
                used_sec: used,
                remaining_sec: limit.saturating_sub(used),
                updated_at_utc: r.get(5)?,
            })
        },
    )
    .map_err(|e| format!("Failed querying daily skip budget: {e}"))
}

// Half-open UTC reservations include the exam, even for older rows with no
// reserved_end_utc. Adjacent study blocks are legal; overlapping ones are not.
fn ensure_learning_slot_available(conn: &Connection, start: &str, end: &str, reserved: Option<&str>, exam_seconds: u64, exclude_session: Option<&str>) -> Result<(), String> {
    let valid: bool = conn.query_row(
        "SELECT COALESCE(julianday(?1) < julianday(?2)
            AND (?3 IS NULL OR (julianday(?3) IS NOT NULL AND julianday(?3) >= julianday(?2))), 0)",
        params![start, end, reserved], |r| r.get(0)
    ).map_err(|e| e.to_string())?;
    if !valid { return Err("Invalid learning reservation timestamps.".to_string()); }
    let conflict: Option<(String, String)> = conn.query_row(
        "SELECT COALESCE(c.short_title,c.title), s.scheduled_date_local
         FROM learning_sessions s JOIN courses c ON c.id=s.course_id
         WHERE c.status='active' AND s.state != 'completed'
           AND (?5 IS NULL OR s.id != ?5)
           AND unixepoch(s.scheduled_start_utc) <
               MAX(COALESCE(unixepoch(?3),unixepoch(?2)),unixepoch(?2)+?4)
           AND MAX(COALESCE(unixepoch(s.reserved_end_utc),unixepoch(s.scheduled_end_utc)),
                   unixepoch(s.scheduled_end_utc)+s.exam_duration_sec) > unixepoch(?1)
         ORDER BY julianday(s.scheduled_start_utc) LIMIT 1",
        params![start,end,reserved,exam_seconds as i64,exclude_session],
        |r| Ok((r.get(0)?,r.get(1)?))
    ).optional().map_err(|e| e.to_string())?;
    if let Some((title,date))=conflict {
        return Err(format!("Study time already occupied by {title} on {date}. Choose another time (including the exam)."));
    }
    let personal_conflict: Option<String> = conn.query_row(
        "SELECT title FROM plan_blocks
         WHERE start_sec < MAX(COALESCE(unixepoch(?3),unixepoch(?2)),unixepoch(?2)+?4)
           AND end_sec > unixepoch(?1) LIMIT 1",
        params![start,end,reserved,exam_seconds as i64],
        |r| r.get(0)
    ).optional().map_err(|e| e.to_string())?;
    if let Some(title) = personal_conflict {
        return Err(format!("Study time overlaps a personal activity: {title}. Choose another time (including the exam)."));
    }
    Ok(())
}

fn insert_session_with_segments_tx(
    tx: &Connection,
    course_id: &str,
    plan_id: &str,
    sess: &ScheduledLearningSessionDto,
) -> Result<(), String> {
    if sess.state != "completed" {
        ensure_learning_slot_available(tx, &sess.scheduled_start_utc, &sess.scheduled_end_utc, sess.reserved_end_utc.as_deref(), sess.exam_duration_sec, None)?;
    }
    let target_quota = if sess.target_quota_sec > 0 {
        sess.target_quota_sec
    } else {
        sess.total_duration_sec
    };
    let cursor_start = sess
        .segments
        .first()
        .map(|s| s.start_sec)
        .unwrap_or(sess.cursor_start_sec);

    tx.execute(
        "INSERT INTO learning_sessions (
            id, course_id, plan_id, session_number, title, total_duration_sec,
            scheduled_date_local, scheduled_start_utc, scheduled_end_utc, reserved_end_utc,
            exam_duration_sec, timezone_id, state, session_mode, cursor_start_sec,
            cursor_start_video_index, target_quota_sec, unique_covered_sec, skipped_sec,
            completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent,
            assessment_status, xp_pending_event_id
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25)",
        params![
            sess.id,
            course_id,
            plan_id,
            sess.session_number as i64,
            sess.title,
            sess.total_duration_sec as i64,
            sess.scheduled_date_local,
            sess.scheduled_start_utc,
            sess.scheduled_end_utc,
            sess.reserved_end_utc,
            sess.exam_duration_sec as i64,
            sess.timezone_id,
            sess.state,
            sess.session_mode,
            cursor_start as i64,
            sess.cursor_start_video_index as i64,
            target_quota as i64,
            sess.unique_covered_sec as i64,
            sess.skipped_sec as i64,
            sess.completed_at_utc,
            sess.actual_elapsed_sec as i64,
            sess.verified_coverage_sec as i64,
            sess.coverage_percent as i64,
            sess.assessment_status,
            sess.xp_pending_event_id
        ],
    )
    .map_err(|e| format!("Failed inserting session: {e}"))?;

    for seg in &sess.segments {
        let pos_json = serde_json::to_string(&seg.source_position)
            .map_err(|e| format!("Invalid segment source_position JSON: {e}"))?;
        tx.execute(
            "INSERT INTO learning_session_segments (id, session_id, course_id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, chapter_label, source_position_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                seg.id,
                sess.id,
                course_id,
                seg.order_index as i64,
                seg.source_video_id,
                seg.video_id,
                seg.video_title,
                seg.start_sec as i64,
                seg.end_sec as i64,
                seg.duration_sec as i64,
                seg.chapter_label,
                pos_json
            ],
        )
        .map_err(|e| format!("Failed inserting session segment: {e}"))?;
    }
    Ok(())
}

fn extend_adaptive_session_segments_tx(
    tx: &Connection,
    course_id: &str,
    session_id: &str,
) -> Result<u64, String> {
    let target_quota_sec: u64 = tx
        .query_row(
            "SELECT CASE WHEN target_quota_sec > 0 THEN target_quota_sec ELSE total_duration_sec END FROM learning_sessions WHERE id = ?1",
            params![session_id],
            |r| r.get::<_, i64>(0),
        )
        .map_err(|e| e.to_string())?
        .max(0) as u64;

    let mut seg_stmt = tx
        .prepare(
            "SELECT id, order_index, source_video_id, start_sec, end_sec
             FROM learning_session_segments WHERE session_id = ?1 ORDER BY order_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let segs: Vec<(String, u32, String, f64, f64)> = seg_stmt
        .query_map(params![session_id], |r| {
            Ok((
                r.get(0)?,
                r.get::<_, i64>(1)? as u32,
                r.get(2)?,
                r.get::<_, i64>(3)? as f64,
                r.get::<_, i64>(4)? as f64,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    if segs.is_empty() {
        return Ok(0);
    }

    let mut skip_by_vid: HashMap<String, Vec<(f64, f64)>> = HashMap::new();
    {
        let mut sk_stmt = tx
            .prepare("SELECT source_video_id, start_sec, end_sec FROM skipped_intervals WHERE session_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = sk_stmt
            .query_map(params![session_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)? as f64,
                    r.get::<_, i64>(2)? as f64,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (sv_id, s, e) = row.map_err(|er| er.to_string())?;
            skip_by_vid.entry(sv_id).or_default().push((s, e));
        }
    }
    for list in skip_by_vid.values_mut() {
        *list = merge_intervals_rust(std::mem::take(list), 0.0, f64::INFINITY);
    }

    let mut total_unskipped: f64 = 0.0;
    for (_, _, sv_id, s_start, s_end) in &segs {
        let skipped = skip_by_vid.get(sv_id).map(Vec::as_slice).unwrap_or(&[]);
        let net = subtract_intervals_rust(vec![(*s_start, *s_end)], skipped);
        total_unskipped += net.iter().map(|(a, b)| (b - a).max(0.0)).sum::<f64>();
    }

    let mut last_end_sec = segs.last().map(|s| s.4.round() as u64).unwrap_or(0);
    let mut needed = (target_quota_sec as f64 - total_unskipped).max(0.0);

    if needed >= 1.0 {
        let (last_seg_id, mut next_order, last_sv_id, last_start, last_end) = segs.last().unwrap().clone();
        let mut vid_stmt = tx
            .prepare(
                "SELECT id, order_index, video_id, title, duration_sec
                 FROM source_videos WHERE course_id = ?1 AND availability = 'available'
                 ORDER BY order_index ASC",
            )
            .map_err(|e| e.to_string())?;
        let videos: Vec<(String, u32, String, String, u64)> = vid_stmt
            .query_map(params![course_id], |r| {
                Ok((
                    r.get(0)?,
                    r.get::<_, i64>(1)? as u32,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)?.max(1) as u64,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        if let Some(start_vid_pos) = videos.iter().position(|v| v.0 == last_sv_id) {
            for (offset_idx, (sv_id, _, vid_id, vid_title, vid_dur)) in videos.iter().enumerate().skip(start_vid_pos) {
                if needed < 1.0 {
                    break;
                }
                let vid_dur_f = *vid_dur as f64;
                let cur_start = if offset_idx == start_vid_pos { last_end } else { 0.0 };
                if cur_start >= vid_dur_f {
                    continue;
                }
                let skipped = skip_by_vid.get(sv_id).map(Vec::as_slice).unwrap_or(&[]);
                let avail_spans = subtract_intervals_rust(vec![(cur_start, vid_dur_f)], skipped);
                let mut new_end = cur_start;
                for (sp_s, sp_e) in avail_spans {
                    let span_len = sp_e - sp_s;
                    if needed <= span_len {
                        new_end = sp_s + needed;
                        needed = 0.0;
                        break;
                    } else {
                        new_end = sp_e;
                        needed -= span_len;
                    }
                }
                let rounded_end = (new_end.ceil() as u64).min(*vid_dur);
                if offset_idx == start_vid_pos {
                    let new_dur = rounded_end.saturating_sub(last_start.round() as u64).max(1);
                    tx.execute(
                        "UPDATE learning_session_segments SET end_sec = ?1, duration_sec = ?2 WHERE id = ?3",
                        params![rounded_end as i64, new_dur as i64, last_seg_id],
                    )
                    .map_err(|e| e.to_string())?;
                    last_end_sec = rounded_end;
                } else if rounded_end > 0 {
                    next_order += 1;
                    let new_seg_id = format!("{session_id}_g{next_order}");
                    let pos_json = serde_json::json!({
                        "kind": "video_seconds",
                        "videoId": vid_id,
                        "positionSec": 0
                    })
                    .to_string();
                    tx.execute(
                        "INSERT INTO learning_session_segments (id, session_id, course_id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, chapter_label, source_position_json)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?8, NULL, ?9)",
                        params![
                            new_seg_id,
                            session_id,
                            course_id,
                            next_order as i64,
                            sv_id,
                            vid_id,
                            vid_title,
                            rounded_end as i64,
                            pos_json
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                    last_end_sec = rounded_end;
                }
            }
        }

        let new_session_span: i64 = tx
            .query_row(
                "SELECT COALESCE(SUM(duration_sec), 1) FROM learning_session_segments WHERE session_id = ?1",
                params![session_id],
                |r| r.get(0),
            )
            .unwrap_or(1);
        tx.execute(
            "UPDATE learning_sessions SET total_duration_sec = ?1 WHERE id = ?2",
            params![new_session_span, session_id],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(last_end_sec)
}

pub(crate) fn reconcile_future_sessions_after_adaptive_shift_tx(
    tx: &Connection,
    course_id: &str,
    active_session_id: &str,
    now_utc: &str,
) -> Result<(), String> {
    let active_num: u32 = tx
        .query_row(
            "SELECT session_number FROM learning_sessions WHERE id = ?1",
            params![active_session_id],
            |r| r.get::<_, i64>(0).map(|v| v.max(1) as u32),
        )
        .map_err(|e| e.to_string())?;

    let mut active_seg_stmt = tx
        .prepare(
            "SELECT source_video_id, start_sec, end_sec
             FROM learning_session_segments
             WHERE session_id = ?1
             ORDER BY order_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let active_segs: Vec<(String, u64, u64)> = active_seg_stmt
        .query_map(params![active_session_id], |r| {
            Ok((
                r.get(0)?,
                r.get::<_, i64>(1)?.max(0) as u64,
                r.get::<_, i64>(2)?.max(0) as u64,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    if active_segs.is_empty() {
        return Ok(());
    }

    let first_start = active_segs.first().unwrap().1;
    let last_seg = active_segs.last().unwrap().clone();
    let updated_active_title = format!(
        "Session {:02}: {}–{}",
        active_num,
        format_hms_clock(first_start),
        format_hms_clock(last_seg.2)
    );
    tx.execute(
        "UPDATE learning_sessions SET title = ?1 WHERE id = ?2",
        params![updated_active_title, active_session_id],
    )
    .map_err(|e| e.to_string())?;

    let mut vid_stmt = tx
        .prepare(
            "SELECT id, video_id, title, duration_sec
             FROM source_videos
             WHERE course_id = ?1 AND availability = 'available'
             ORDER BY order_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let videos: Vec<(String, String, String, u64)> = vid_stmt
        .query_map(params![course_id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get::<_, i64>(3)?.max(1) as u64,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let Some(mut cur_vid_idx) = videos.iter().position(|v| v.0 == last_seg.0) else {
        return Ok(());
    };
    let mut cur_sec = last_seg.2;
    if cur_sec >= videos[cur_vid_idx].3 {
        cur_vid_idx += 1;
        cur_sec = 0;
    }

    let mut fut_stmt = tx
        .prepare(
            "SELECT id, session_number, CASE WHEN target_quota_sec > 0 THEN target_quota_sec ELSE total_duration_sec END
             FROM learning_sessions
             WHERE course_id = ?1
               AND session_number > ?2
               AND state IN ('upcoming', 'ready', 'missed', 'paused')
             ORDER BY session_number ASC",
        )
        .map_err(|e| e.to_string())?;
    let future_sessions: Vec<(String, u32, u64)> = fut_stmt
        .query_map(params![course_id, active_num as i64], |r| {
            Ok((
                r.get(0)?,
                r.get::<_, i64>(1)? as u32,
                r.get::<_, i64>(2)?.max(60) as u64,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    for (f_sess_id, f_num, f_quota) in future_sessions {
        tx.execute(
            "DELETE FROM learning_session_segments WHERE session_id = ?1",
            params![f_sess_id],
        )
        .map_err(|e| e.to_string())?;

        if cur_vid_idx >= videos.len() {
            tx.execute(
                "DELETE FROM learning_sessions WHERE id = ?1",
                params![f_sess_id],
            )
            .map_err(|e| e.to_string())?;
            continue;
        }

        let mut rem = f_quota;
        let mut built: Vec<(String, String, String, u64, u64)> = Vec::new();
        while rem > 0 && cur_vid_idx < videos.len() {
            let (sv_id, vid_id, vid_title, vid_dur) = &videos[cur_vid_idx];
            let avail = vid_dur.saturating_sub(cur_sec);
            if avail == 0 {
                cur_vid_idx += 1;
                cur_sec = 0;
                continue;
            }
            let take = avail.min(rem);
            built.push((
                sv_id.clone(),
                vid_id.clone(),
                vid_title.clone(),
                cur_sec,
                cur_sec + take,
            ));
            cur_sec += take;
            rem -= take;
            if cur_sec >= *vid_dur {
                cur_vid_idx += 1;
                cur_sec = 0;
            }
        }

        if built.is_empty() {
            tx.execute(
                "DELETE FROM learning_sessions WHERE id = ?1",
                params![f_sess_id],
            )
            .map_err(|e| e.to_string())?;
            continue;
        }

        let seg_sum: u64 = built.iter().map(|b| b.4.saturating_sub(b.3)).sum();
        let f_start = built[0].3;
        let f_end = built[built.len() - 1].4;
        let f_title = format!(
            "Session {:02}: {}–{}",
            f_num,
            format_hms_clock(f_start),
            format_hms_clock(f_end)
        );
        tx.execute(
            "UPDATE learning_sessions
             SET title = ?1, total_duration_sec = ?2, cursor_start_sec = ?3
             WHERE id = ?4",
            params![f_title, seg_sum as i64, f_start as i64, f_sess_id],
        )
        .map_err(|e| e.to_string())?;

        for (o_idx, (sv_id, vid_id, vid_title, s_s, s_e)) in built.into_iter().enumerate() {
            let pos_json = serde_json::json!({
                "kind": "video_seconds",
                "videoId": vid_id,
                "positionSec": s_s
            })
            .to_string();
            tx.execute(
                "INSERT INTO learning_session_segments (id, session_id, course_id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, chapter_label, source_position_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11)",
                params![
                    format!("{f_sess_id}_sh_{o_idx}"),
                    f_sess_id,
                    course_id,
                    o_idx as i64,
                    sv_id,
                    vid_id,
                    vid_title,
                    s_s as i64,
                    s_e as i64,
                    s_e.saturating_sub(s_s) as i64,
                    pos_json
                ],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    tx.execute(
        "UPDATE courses SET updated_at_utc = ?1 WHERE id = ?2",
        params![now_utc, course_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn compute_remaining_source_seconds(agg: &LearningCourseAggregateDto) -> u64 {
    let mut covered_or_preserved = 0u64;
    for s in &agg.sessions {
        if matches!(
            s.state.as_str(),
            "completed" | "content_complete" | "exam_ready" | "exam_active"
        ) {
            let span: u64 = s.segments.iter().map(|seg| seg.duration_sec).sum();
            covered_or_preserved += span;
        }
    }
    agg.total_duration_sec.saturating_sub(covered_or_preserved)
}

fn parse_ymd_civil(s: &str) -> Option<(i32, u32, u32)> {
    let parts: Vec<&str> = s.trim().split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let y: i32 = parts[0].parse().ok()?;
    let m: u32 = parts[1].parse().ok()?;
    let d: u32 = parts[2].parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    Some((y, m, d))
}

fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = y as i64 - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m = m as i64;
    let d = d as i64;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    ((y + if m <= 2 { 1 } else { 0 }) as i32, m as u32, d as u32)
}

fn add_days_ymd(ymd: &str, delta: i64) -> Option<String> {
    let (y, m, d) = parse_ymd_civil(ymd)?;
    let (ny, nm, nd) = civil_from_days(days_from_civil(y, m, d) + delta);
    Some(format!("{ny:04}-{nm:02}-{nd:02}"))
}

fn weekday_from_days(z: i64) -> u8 {
    // 1970-01-01 was Thursday (4); Sunday=0..Saturday=6
    ((z + 4).rem_euclid(7)) as u8
}

fn generate_scheduled_dates_rust(start_ymd: &str, weekdays: &[u8], count: usize) -> Vec<String> {
    let active_days: Vec<u8> = if weekdays.is_empty() {
        vec![1, 2, 3, 4, 5]
    } else {
        weekdays.to_vec()
    };
    let Some((y, m, d)) = parse_ymd_civil(start_ymd) else {
        return vec![start_ymd.to_string(); count];
    };
    let mut day_num = days_from_civil(y, m, d);
    let mut out = Vec::with_capacity(count);
    let mut guard = 0usize;
    while out.len() < count && guard < 4000 {
        if active_days.contains(&weekday_from_days(day_num)) {
            let (cy, cm, cd) = civil_from_days(day_num);
            out.push(format!("{cy:04}-{cm:02}-{cd:02}"));
        }
        day_num += 1;
        guard += 1;
    }
    out
}

fn add_minutes_utc_clock(date_local: &str, hhmm: &str, add_min: u32) -> String {
    let parts: Vec<&str> = hhmm.split(':').collect();
    let base_h: u32 = parts.first().and_then(|s| s.parse().ok()).unwrap_or(19);
    let base_m: u32 = parts.get(1).and_then(|s| s.parse().ok()).unwrap_or(30);
    let total_m = base_h * 60 + base_m + add_min;
    let day_offset = (total_m / 1440) as i64;
    let rem_m = total_m % 1440;
    let end_date = if day_offset > 0 {
        add_days_ymd(date_local, day_offset).unwrap_or_else(|| date_local.to_string())
    } else {
        date_local.to_string()
    };
    format!("{end_date}T{:02}:{:02}:00Z", rem_m / 60, rem_m % 60)
}

fn detect_preferred_time_conflicts_conn(
    conn: &Connection,
    course_id: &str,
    preferred_hhmm: &str,
    total_block_min: u32,
) -> Result<(u32, Option<String>), String> {
    let parse_min = |s: &str| -> u32 {
        let p: Vec<&str> = s.split(':').collect();
        p.first().and_then(|v| v.parse::<u32>().ok()).unwrap_or(19) * 60
            + p.get(1).and_then(|v| v.parse::<u32>().ok()).unwrap_or(30)
    };
    let my_start = parse_min(preferred_hhmm);
    let my_end = my_start + total_block_min;

    let mut stmt = conn
        .prepare(
            "SELECT c.short_title, c.title, lp.preferred_time_local, lp.daily_minutes, lp.exam_duration_minutes
             FROM courses c
             JOIN learning_plans lp ON lp.course_id = c.id AND lp.is_active = 1
             WHERE c.id != ?1 AND c.status = 'active' AND c.integrity_status = 'ok'",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![course_id], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?.max(1) as u32,
                r.get::<_, i64>(4)?.max(0) as u32,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut names = Vec::new();
    for r in rows {
        let (short_t, title, other_time, other_daily, other_exam) = r.map_err(|e| e.to_string())?;
        let o_start = parse_min(&other_time);
        let o_end = o_start + other_daily + other_exam;
        if my_start < o_end && o_start < my_end {
            names.push(format!(
                "{} ({})",
                short_t.unwrap_or_else(|| derive_short_course_title(&title)),
                other_time
            ));
        }
    }
    let cnt = names.len() as u32;
    let summary = if cnt == 0 {
        None
    } else {
        Some(format!("Overlaps daily slot with {}", names.join(", ")))
    };
    Ok((cnt, summary))
}

pub(crate) fn recompute_session_coverage_tx(
    conn: &Connection,
    session_id: &str,
) -> Result<WatchTickPersistedSummary, String> {
    let mut seg_stmt = conn
        .prepare("SELECT id, source_video_id, start_sec, end_sec, duration_sec FROM learning_session_segments WHERE session_id = ?1")
        .map_err(|e| e.to_string())?;
    let segs: Vec<(String, String, f64, f64, u64)> = seg_stmt
        .query_map(params![session_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)? as f64,
                r.get::<_, i64>(3)? as f64,
                r.get::<_, i64>(4)?.max(1) as u64,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let (actual_elapsed_sec, stored_quota, session_state): (u64, u64, String) = conn
        .query_row(
            "SELECT actual_elapsed_sec, CASE WHEN target_quota_sec > 0 THEN target_quota_sec ELSE total_duration_sec END, state
             FROM learning_sessions WHERE id = ?1",
            params![session_id],
            |r| Ok((r.get::<_, i64>(0)?.max(0) as u64, r.get::<_, i64>(1)?.max(0) as u64, r.get(2)?)),
        )
        .unwrap_or((0, 0, "ready".to_string()));

    let mut total_unskipped_dur = 0u64;
    let mut total_unique_watched = 0u64;
    let mut total_skipped = 0u64;

    for (seg_id, sv_id, s_start, s_end, _seg_dur) in &segs {
        let mut iv_stmt = conn
            .prepare("SELECT start_sec, end_sec FROM watched_intervals WHERE session_id = ?1 AND segment_id = ?2")
            .map_err(|e| e.to_string())?;
        let raw_w: Vec<(f64, f64)> = iv_stmt
            .query_map(params![session_id, seg_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut sk_stmt = conn
            .prepare("SELECT start_sec, end_sec FROM skipped_intervals WHERE session_id = ?1 AND source_video_id = ?2")
            .map_err(|e| e.to_string())?;
        let raw_sk: Vec<(f64, f64)> = sk_stmt
            .query_map(params![session_id, sv_id], |r| {
                Ok((r.get::<_, i64>(0)? as f64, r.get::<_, i64>(1)? as f64))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let merged_sk = merge_intervals_rust(raw_sk, *s_start, *s_end);
        let merged_w = merge_intervals_rust(raw_w, *s_start, *s_end);
        let net_w = subtract_intervals_rust(merged_w, &merged_sk);

        let sk_sec = merged_sk.iter().map(|(a, b)| (b - a).max(0.0)).sum::<f64>().round() as u64;
        let w_sec = net_w.iter().map(|(a, b)| (b - a).max(0.0)).sum::<f64>().round() as u64;
        let seg_span = (*s_end - *s_start).max(0.0).round() as u64;

        total_skipped += sk_sec;
        total_unskipped_dur += seg_span.saturating_sub(sk_sec);
        total_unique_watched += w_sec;
    }

    let effective_quota = if stored_quota > 0 {
        stored_quota.min(total_unskipped_dur.max(stored_quota))
    } else {
        total_unskipped_dur
    };
    let bounded_quota = if total_unskipped_dur > 0 {
        effective_quota.min(total_unskipped_dur.max(total_unique_watched))
    } else {
        0
    };
    let capped_unique = total_unique_watched.min(bounded_quota.max(total_unique_watched));
    let allowed_missing_sec = max_allowed_missing_sec(bounded_quota);
    let missing_sec = bounded_quota.saturating_sub(capped_unique);

    let overall_pct = if bounded_quota > 0 {
        ((capped_unique as f64 / bounded_quota as f64) * 100.0)
            .round()
            .min(100.0) as u32
    } else if total_skipped > 0 {
        100
    } else {
        0
    };

    let eligible = !segs.is_empty()
        && ((bounded_quota > 0 && capped_unique > 0 && missing_sec <= allowed_missing_sec)
            || (bounded_quota == 0 && total_unskipped_dur == 0 && total_skipped > 0));

    Ok(WatchTickPersistedSummary {
        session_id: session_id.to_string(),
        actual_elapsed_sec,
        verified_coverage_sec: capped_unique,
        unique_covered_sec: capped_unique,
        skipped_sec: total_skipped,
        target_quota_sec: bounded_quota,
        missing_sec,
        allowed_missing_sec,
        coverage_percent: overall_pct,
        eligible_for_completion: eligible,
        session_state,
    })
}

fn load_course_aggregate_conn(
    conn: &Connection,
    course_id: &str,
) -> Result<LearningCourseAggregateDto, String> {
    let (
        id,
        title,
        short_title,
        source_kind,
        normalized_source_key,
        canonical_url,
        channel_name,
        thumbnail_url,
        status,
        total_duration_sec,
        created_at_utc,
        updated_at_utc,
        metadata_verification_state,
        metadata_provider,
        metadata_verified_at_utc,
        integrity_status,
        integrity_reason,
        scheduling_mode,
        plan_version,
        policy_version,
        exam_duration_minutes,
    ): (
        String,
        String,
        Option<String>,
        String,
        String,
        String,
        String,
        Option<String>,
        String,
        u64,
        String,
        String,
        String,
        String,
        Option<String>,
        String,
        Option<String>,
        String,
        u32,
        String,
        u32,
    ) = conn
        .query_row(
            "SELECT id, title, short_title, source_kind, normalized_source_key, canonical_url, channel_name, thumbnail_url, status, total_duration_sec, created_at_utc, updated_at_utc,
                    metadata_verification_state, metadata_provider, metadata_verified_at_utc, integrity_status, integrity_reason, scheduling_mode, plan_version, policy_version, exam_duration_minutes
             FROM courses WHERE id = ?1",
            params![course_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get::<_, i64>(9)?.max(0) as u64,
                    r.get(10)?,
                    r.get(11)?,
                    r.get(12)?,
                    r.get(13)?,
                    r.get(14)?,
                    r.get(15)?,
                    r.get(16)?,
                    r.get(17)?,
                    r.get::<_, i64>(18)?.max(1) as u32,
                    r.get(19)?,
                    r.get::<_, i64>(20)?.max(0) as u32,
                ))
            },
        )
        .map_err(|_| format!("Course \"{course_id}\" not found."))?;

    let (
        daily_target_minutes,
        start_date_local,
        weekdays_json,
        preferred_start_time_local,
        timezone_id,
        target_completion_date_local,
    ): (u32, String, String, String, String, Option<String>) = conn
        .query_row(
            "SELECT daily_minutes, start_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local
             FROM learning_plans WHERE course_id = ?1 AND is_active = 1
             ORDER BY version DESC LIMIT 1",
            params![course_id],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?.max(1) as u32,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            },
        )
        .map_err(|e| format!("Active learning plan missing for course: {e}"))?;

    let selected_weekdays: Vec<u8> =
        serde_json::from_str(&weekdays_json).unwrap_or_else(|_| vec![1, 2, 3, 4, 5]);

    let mut v_stmt = conn
        .prepare(
            "SELECT id, order_index, video_id, title, channel_name, duration_sec, thumbnail_url, availability, chapters_json, duration_source, is_live_or_unbounded
             FROM source_videos WHERE course_id = ?1 ORDER BY order_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let videos: Vec<SourceVideoDto> = v_stmt
        .query_map(params![course_id], |r| {
            let chapters_raw: Option<String> = r.get(8)?;
            let chapters = chapters_raw.and_then(|s| serde_json::from_str::<Value>(&s).ok());
            Ok(SourceVideoDto {
                id: r.get(0)?,
                order_index: r.get::<_, i64>(1)? as u32,
                video_id: r.get(2)?,
                title: r.get(3)?,
                channel_name: r.get(4)?,
                duration_sec: r.get::<_, i64>(5)?.max(0) as u64,
                thumbnail_url: r.get(6)?,
                availability: r.get(7)?,
                chapters,
                duration_source: r.get(9)?,
                is_live_or_unbounded: r.get::<_, i64>(10)? != 0,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut s_stmt = conn
        .prepare(
            "SELECT id, plan_id, session_number, title, total_duration_sec, scheduled_date_local, scheduled_start_utc, scheduled_end_utc, reserved_end_utc, exam_duration_sec, timezone_id, state, session_mode, cursor_start_sec, cursor_start_video_index, target_quota_sec, unique_covered_sec, skipped_sec, completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent, assessment_status, xp_pending_event_id
             FROM learning_sessions WHERE course_id = ?1 ORDER BY session_number ASC",
        )
        .map_err(|e| e.to_string())?;

    let mut sessions: Vec<ScheduledLearningSessionDto> = s_stmt
        .query_map(params![course_id], |r| {
            Ok(ScheduledLearningSessionDto {
                id: r.get(0)?,
                plan_id: r.get(1)?,
                session_number: r.get::<_, i64>(2)? as u32,
                title: r.get(3)?,
                total_duration_sec: r.get::<_, i64>(4)?.max(0) as u64,
                segments: Vec::new(),
                course_id: course_id.to_string(),
                scheduled_date_local: r.get(5)?,
                scheduled_start_utc: r.get(6)?,
                scheduled_end_utc: r.get(7)?,
                reserved_end_utc: r.get(8)?,
                exam_duration_sec: r.get::<_, i64>(9)?.max(0) as u64,
                timezone_id: r.get(10)?,
                state: r.get(11)?,
                session_mode: r.get(12)?,
                cursor_start_sec: r.get::<_, i64>(13)?.max(0) as u64,
                cursor_start_video_index: r.get::<_, i64>(14)?.max(0) as u32,
                target_quota_sec: r.get::<_, i64>(15)?.max(0) as u64,
                unique_covered_sec: r.get::<_, i64>(16)?.max(0) as u64,
                skipped_sec: r.get::<_, i64>(17)?.max(0) as u64,
                completed_at_utc: r.get(18)?,
                actual_elapsed_sec: r.get::<_, i64>(19)?.max(0) as u64,
                verified_coverage_sec: r.get::<_, i64>(20)?.max(0) as u64,
                coverage_percent: r.get::<_, i64>(21)?.clamp(0, 100) as u32,
                assessment_status: r.get(22)?,
                xp_pending_event_id: r.get(23)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut completed_sessions_count = 0u32;
    let mut verified_covered_sec = 0u64;

    for sess in &mut sessions {
        let mut seg_stmt = conn
            .prepare(
                "SELECT id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, chapter_label, source_position_json
                 FROM learning_session_segments WHERE session_id = ?1 ORDER BY order_index ASC",
            )
            .map_err(|e| e.to_string())?;
        let segments: Vec<PlannedSessionSegmentDto> = seg_stmt
            .query_map(params![sess.id], |r| {
                let pos_str: String = r.get(9)?;
                let pos_val = serde_json::from_str::<Value>(&pos_str).unwrap_or(Value::Null);
                Ok(PlannedSessionSegmentDto {
                    id: r.get(0)?,
                    order_index: r.get::<_, i64>(1)? as u32,
                    source_video_id: r.get(2)?,
                    video_id: r.get(3)?,
                    video_title: r.get(4)?,
                    start_sec: r.get::<_, i64>(5)? as u64,
                    end_sec: r.get::<_, i64>(6)? as u64,
                    duration_sec: r.get::<_, i64>(7)? as u64,
                    chapter_label: r.get(8)?,
                    source_position: pos_val,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        sess.segments = segments;
        if sess.state == "completed" {
            completed_sessions_count += 1;
        }
        verified_covered_sec += sess.verified_coverage_sec.min(sess.total_duration_sec);
    }

    let mut cp_stmt = conn
        .prepare(
            "SELECT session_id, course_id, segment_id, video_id, position_sec, playback_rate, furthest_reached_sec, last_player_state, write_seq, updated_at_utc
             FROM playback_checkpoints WHERE course_id = ?1",
        )
        .map_err(|e| e.to_string())?;
    let mut checkpoints = HashMap::new();
    let cp_rows = cp_stmt
        .query_map(params![course_id], |r| {
            Ok(LearningPlaybackCheckpointDto {
                session_id: r.get(0)?,
                course_id: r.get(1)?,
                segment_id: r.get(2)?,
                video_id: r.get(3)?,
                position_sec: r.get(4)?,
                playback_rate: r.get(5)?,
                furthest_reached_sec: r.get(6)?,
                last_player_state: r.get(7)?,
                write_seq: r.get::<_, i64>(8)?.max(0) as u64,
                updated_at_utc: r.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;
    for cp in cp_rows {
        let item = cp.map_err(|e| e.to_string())?;
        checkpoints.insert(item.session_id.clone(), item);
    }

    let mut note_stmt = conn
        .prepare(
            "SELECT id, course_id, session_id, ref_type, title, body, timestamp_sec, created_at_utc
             FROM course_content_refs WHERE course_id = ?1 ORDER BY updated_at_utc DESC",
        )
        .map_err(|e| e.to_string())?;
    let notes: Vec<LearningContentReferenceDto> = note_stmt
        .query_map(params![course_id], |r| {
            Ok(LearningContentReferenceDto {
                id: r.get(0)?,
                course_id: r.get(1)?,
                session_id: r.get(2)?,
                source_kind: r.get(3)?,
                title: r.get(4)?,
                content_text: r.get(5)?,
                anchor_sec: r.get::<_, Option<i64>>(6)?.map(|v| v.max(0) as u64),
                created_at_utc: r.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let total_sessions_count = sessions.len() as u32;
    let completion_percent = if total_duration_sec > 0 {
        ((verified_covered_sec as f64 / total_duration_sec as f64) * 100.0)
            .round()
            .min(100.0) as u32
    } else {
        0
    };

    let today_skip_allowance = conn
        .query_row(
            "SELECT course_id, civil_date_local, timezone_id, limit_sec, used_sec, updated_at_utc
             FROM daily_skip_budgets
             WHERE course_id = ?1
             ORDER BY civil_date_local DESC LIMIT 1",
            params![course_id],
            |r| {
                let limit = r.get::<_, i64>(3)?.max(0) as u64;
                let used = r.get::<_, i64>(4)?.max(0) as u64;
                Ok(DailySkipBudgetDto {
                    course_id: r.get(0)?,
                    civil_date_local: r.get(1)?,
                    timezone_id: r.get(2)?,
                    limit_sec: limit,
                    used_sec: used,
                    remaining_sec: limit.saturating_sub(used),
                    updated_at_utc: r.get(5)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;

    Ok(LearningCourseAggregateDto {
        id,
        title,
        short_title,
        source_kind,
        source_url: canonical_url,
        normalized_source_key,
        channel_name,
        thumbnail_url,
        status,
        metadata_verification_state,
        metadata_provider,
        metadata_verified_at_utc,
        integrity_status,
        integrity_reason,
        scheduling_mode,
        plan_version,
        policy_version,
        daily_target_minutes,
        exam_duration_minutes,
        preferred_start_time_local,
        selected_weekdays,
        start_date_local,
        target_completion_date_local,
        timezone_id,
        total_duration_sec,
        completed_sessions_count,
        total_sessions_count,
        verified_covered_sec,
        completion_percent,
        created_at_utc,
        updated_at_utc,
        videos,
        sessions,
        checkpoints,
        notes,
        today_skip_allowance,
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_app_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("me_learn_store_{tag}_{}_{}", std::process::id(), nanos))
    }

    pub(crate) fn sample_course_input() -> CreateCourseInput {
        CreateCourseInput {
            id: "course_rust_1".into(),
            title: "Rust Async Internals".into(),
            short_title: Some("Rust Async".into()),
            source_kind: "youtube_video".into(),
            source_url: "https://www.youtube.com/watch?v=M7lc1UVf-VE".into(),
            normalized_source_key: "yt:video:M7lc1UVf-VE".into(),
            channel_name: "Google Developers".into(),
            thumbnail_url: None,
            metadata_verification_state: "verified".into(),
            metadata_provider: "youtube_player".into(),
            metadata_verified_at_utc: Some("2026-12-08T10:00:00Z".into()),
            scheduling_mode: "fixed_duration".into(),
            policy_version: "2026.03.1.1".into(),
            config_hash: "cfg_sample01".into(),
            created_at_utc: "2026-12-08T10:00:00Z".into(),
            videos: vec![SourceVideoDto {
                id: "sv_1".into(),
                order_index: 0,
                video_id: "M7lc1UVf-VE".into(),
                title: "Rust Async Internals".into(),
                channel_name: Some("Google Developers".into()),
                duration_sec: 120,
                thumbnail_url: None,
                availability: "available".into(),
                duration_source: "youtube_player".into(),
                is_live_or_unbounded: false,
                chapters: None,
            }],
            plan_id: "plan_1".into(),
            segmentation_mode: "fixed_duration".into(),
            daily_minutes: 2,
            exam_duration_minutes: 15,
            start_date_local: "2026-12-08".into(),
            estimated_completion_date_local: "2026-12-08".into(),
            target_completion_date_local: None,
            selected_weekdays: vec![1, 2, 3, 4, 5],
            preferred_time_local: "19:30".into(),
            timezone_id: "UTC".into(),
            total_duration_sec: 120,
            sessions: vec![ScheduledLearningSessionDto {
                id: "sess_1".into(),
                session_number: 1,
                title: "Session 01 — Rust Async Internals".into(),
                total_duration_sec: 120,
                segments: vec![PlannedSessionSegmentDto {
                    id: "seg_1".into(),
                    order_index: 0,
                    source_video_id: "sv_1".into(),
                    video_id: "M7lc1UVf-VE".into(),
                    video_title: "Rust Async Internals".into(),
                    start_sec: 0,
                    end_sec: 120,
                    duration_sec: 120,
                    chapter_label: None,
                    source_position: serde_json::json!({"kind":"video_seconds","videoId":"M7lc1UVf-VE","positionSec":0}),
                }],
                course_id: "course_rust_1".into(),
                plan_id: "plan_1".into(),
                scheduled_date_local: "2026-12-08".into(),
                scheduled_start_utc: "2026-12-08T19:30:00Z".into(),
                scheduled_end_utc: "2026-12-08T19:32:00Z".into(),
                reserved_end_utc: Some("2026-12-08T19:47:00Z".into()),
                exam_duration_sec: 900,
                timezone_id: "UTC".into(),
                state: "ready".into(),
                session_mode: "adaptive_daily".into(),
                cursor_start_sec: 0,
                cursor_start_video_index: 0,
                target_quota_sec: 120,
                unique_covered_sec: 0,
                skipped_sec: 0,
                completed_at_utc: None,
                actual_elapsed_sec: 0,
                verified_coverage_sec: 0,
                coverage_percent: 0,
                assessment_status: "not_implemented".into(),
                xp_pending_event_id: None,
            }],
        }
    }

    #[test]
    fn learning_reservations_block_overlap_and_allow_adjacent_slots() {
        let dir = test_app_dir("reservation_conflicts");
        let store = LearningStore::new(&dir);
        store.create_course_with_plan_inner(sample_course_input(), false).unwrap();
        let conn = store.open_conn().unwrap();
        let check = |start,end,reserved,exam| ensure_learning_slot_available(&conn,start,end,reserved,exam,None);
        assert!(check("2026-12-08T19:30:00Z","2026-12-08T20:00:00Z",None,900).is_err());
        assert!(check("2026-12-08T19:40:00Z","2026-12-08T20:00:00Z",None,900).is_err());
        assert!(check("2026-12-08T19:47:00Z","2026-12-08T20:00:00Z",None,900).is_ok());
        assert!(check("2026-12-08T19:00:00Z","2026-12-08T19:15:00Z",None,900).is_ok());
        assert!(check("2026-12-09T00:30:00+05:00","2026-12-09T01:00:00+05:00",None,900).is_err());
        assert!(check("invalid","2026-12-08T20:00:00Z",None,900).is_err());
        conn.execute("INSERT INTO plan_blocks(id,title,category,start_sec,end_sec) VALUES('personal_test','Personal activity','Work',unixepoch('2026-12-08T21:00:00Z'),unixepoch('2026-12-08T21:30:00Z'))",[]).unwrap();
        assert!(check("2026-12-08T20:30:00Z","2026-12-08T21:00:00Z",None,900).is_err());
        assert!(check("2026-12-08T21:30:00Z","2026-12-08T22:00:00Z",None,900).is_ok());
        drop(conn);
        let mut second = sample_course_input();
        second.id = "course_conflict".into();
        second.title = "Conflicting course".into();
        second.normalized_source_key = "yt:video:5NgNicANyqM".into();
        second.source_url = "https://www.youtube.com/watch?v=5NgNicANyqM".into();
        second.plan_id = "plan_conflict".into();
        second.videos[0].id = "sv_conflict".into();
        second.videos[0].video_id = "5NgNicANyqM".into();
        second.sessions[0].id = "sess_conflict".into();
        second.sessions[0].course_id = second.id.clone();
        second.sessions[0].plan_id = second.plan_id.clone();
        second.sessions[0].segments[0].id = "seg_conflict".into();
        second.sessions[0].segments[0].source_video_id = "sv_conflict".into();
        second.sessions[0].segments[0].video_id = "5NgNicANyqM".into();
        second.sessions[0].segments[0].source_position = serde_json::json!({"kind":"video_seconds","videoId":"5NgNicANyqM","positionSec":0});
        let err=store.create_course_with_plan_inner(second, false).err().expect("overlap must be rejected");
        assert!(err.contains("Study time already occupied"), "{err}");
        let conn=store.open_conn().unwrap();
        let count:i64=conn.query_row("SELECT COUNT(*) FROM courses",[],|r|r.get(0)).unwrap();
        assert_eq!(count,1,"rejected course must not leave partial rows");
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn tutor_revision_is_persistent_validated_and_separate_from_learning_progress() {
        let dir=test_app_dir("tutor_revision");
        let store=LearningStore::new(&dir);
        let course=store.create_course_with_plan_inner(sample_course_input(),false).unwrap();
        let session=&course.sessions[0].id;
        assert_eq!(store.get_tutor_revision(session).unwrap(),"[]");
        let payload=r#"[{"topicId":"source:semaphore","attempted":3,"correct":1,"lastReviewedUtc":"2026-12-08T00:00:00Z"}]"#;
        store.save_tutor_revision(session,payload).unwrap();
        assert!(store.save_tutor_revision(session,r#"[{"topicId":"a","attempted":1,"correct":2,"lastReviewedUtc":"x"}]"#).is_err());
        assert!(store.save_tutor_revision("missing-session",payload).is_err());
        let conn=store.open_conn().unwrap();
        let state:String=conn.query_row("SELECT state FROM learning_sessions WHERE id=?1",params![session],|r|r.get(0)).unwrap();
        assert_eq!(state,course.sessions[0].state);
        drop(conn);
        drop(store);
        let reopened=LearningStore::new(&dir);
        assert_eq!(reopened.get_tutor_revision(session).unwrap(),payload);
        drop(reopened);
        let _=std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn full_encrypted_sqlcipher_lifecycle_rollback_and_reopen() {
        let dir = test_app_dir("lifecycle");
        let store = LearningStore::new(&dir);

        // 1. Atomic creation + persistence (legacy 2-minute QA fixture bypasses 30m ordinary gate via inner helper)
        let created = store
            .create_course_with_plan_inner(sample_course_input(), false)
            .unwrap();
        assert_eq!(created.sessions.len(), 1);
        assert_eq!(created.integrity_status, "ok");

        // Verify encrypted SQLite file is unreadable without key (wrong key rejection!)
        let raw_conn = Connection::open(&store.db_path).unwrap();
        raw_conn
            .execute_batch("PRAGMA key = \"x'0000000000000000000000000000000000000000000000000000000000000000'\";")
            .unwrap();
        assert!(raw_conn.query_row("SELECT COUNT(*) FROM courses;", [], |r| r.get::<_, i64>(0)).is_err());
        drop(raw_conn);

        // 2. Reject invalid transaction (duplicate key & empty title) cleanly without corruption
        assert!(store
            .create_course_with_plan_inner(sample_course_input(), false)
            .is_err());

        // 3. Monotonic checkpoint sequence prevents out-of-order regression
        store
            .save_playback_checkpoint(SaveCheckpointInput {
                session_id: "sess_1".into(),
                course_id: "course_rust_1".into(),
                segment_id: "seg_1".into(),
                video_id: "M7lc1UVf-VE".into(),
                position_sec: 64.5,
                playback_rate: 1.0,
                furthest_reached_sec: 64.5,
                last_player_state: 2,
                write_seq: 5,
                updated_at_utc: "2026-12-08T10:05:00Z".into(),
            })
            .unwrap();
        store
            .save_playback_checkpoint(SaveCheckpointInput {
                session_id: "sess_1".into(),
                course_id: "course_rust_1".into(),
                segment_id: "seg_1".into(),
                video_id: "M7lc1UVf-VE".into(),
                position_sec: 12.0,
                playback_rate: 1.0,
                furthest_reached_sec: 12.0,
                last_player_state: 1,
                write_seq: 3,
                updated_at_utc: "2026-12-08T10:04:00Z".into(),
            })
            .unwrap();

        // Record watched intervals in realistic <=10s poll ticks
        for chunk in 0..10 {
            let s = (chunk * 11) as f64;
            let e = (s + 11.0).min(110.0);
            store
                .record_watched_interval(RecordWatchTickInput {
                    session_id: "sess_1".into(),
                    segment_id: "seg_1".into(),
                    start_sec: s,
                    end_sec: e,
                    add_elapsed_sec: e - s,
                    recorded_at_utc: "2026-12-08T10:05:00Z".into(),
                })
                .unwrap();
        }
        // Reject spoofed bulk single interval (>20s span)
        assert!(store
            .record_watched_interval(RecordWatchTickInput {
                session_id: "sess_1".into(),
                segment_id: "seg_1".into(),
                start_sec: 0.0,
                end_sec: 120.0,
                add_elapsed_sec: 1.0,
                recorded_at_utc: "2026-12-08T10:05:05Z".into(),
            })
            .is_err());

        // Completion BLOCKED at 92% (110/120) — old 90% loophole eliminated!
        assert!(store
            .complete_learning_session(CompleteSessionInput {
                session_id: "sess_1".into(),
                course_id: "course_rust_1".into(),
                completed_at_utc: "2026-12-08T10:05:05Z".into(),
            })
            .is_err());

        // Fresh store simulates process restart -> monotonic write_seq=5 checkpoint intact!
        let reopened_store = LearningStore::new(&dir);
        let reloaded = reopened_store
            .get_course_aggregate("course_rust_1", Some("2026-12-08"))
            .unwrap();
        assert_eq!(reloaded.checkpoints["sess_1"].position_sec, 64.5);
        assert_eq!(reloaded.checkpoints["sess_1"].write_seq, 5);
        assert_eq!(reloaded.sessions[0].state, "in_progress");

        // Complete remaining up to 119/120 (within min(2, floor(120*0.01)) = 1s tolerance)
        let tick_final = reopened_store
            .record_watched_interval(RecordWatchTickInput {
                session_id: "sess_1".into(),
                segment_id: "seg_1".into(),
                start_sec: 110.0,
                end_sec: 119.0,
                add_elapsed_sec: 9.0,
                recorded_at_utc: "2026-12-08T10:06:00Z".into(),
            })
            .unwrap();
        assert!(tick_final.eligible_for_completion);

        let comp = reopened_store
            .complete_learning_session(CompleteSessionInput {
                session_id: "sess_1".into(),
                course_id: "course_rust_1".into(),
                completed_at_utc: "2026-12-08T10:06:05Z".into(),
            })
            .unwrap();
        assert!(comp.course_completed);
        assert_eq!(comp.xp_eligible_minutes, 1);
        assert_eq!(comp.xp_sync_state, "pending_progression_persistence");

        let outbox = reopened_store.list_progression_outbox().unwrap();
        assert_eq!(outbox.len(), 1);
        assert_eq!(outbox[0].status, "pending");
        reopened_store
            .mark_progression_outbox_applied(&comp.xp_pending_event_id, "2026-12-08T10:06:06Z")
            .unwrap();

        // Note + Overview + Pause/Archive + Atomic Delete
        reopened_store
            .upsert_course_content_ref(UpsertNoteInput {
                id: "note_1".into(),
                course_id: "course_rust_1".into(),
                session_id: Some("sess_1".into()),
                source_kind: "user_notes".into(),
                title: "Key takeaway".into(),
                content_text: "Pin prevents self-referential moves.".into(),
                anchor_sec: Some(64),
                now_utc: "2026-12-08T10:06:10Z".into(),
            })
            .unwrap();

        let overview = reopened_store
            .get_today_learning_overview("2026-12-08", &["2026-12-08".into()])
            .unwrap();
        assert_eq!(overview.stats.completed_sessions_count, 1);
        assert_eq!(overview.stats.completed_courses_count, 1);

        reopened_store
            .update_course_meta_or_status("course_rust_1", None, None, Some("archived"), "2026-12-08T10:07:00Z")
            .unwrap();
        reopened_store.delete_course_atomic("course_rust_1").unwrap();
        assert!(reopened_store.list_courses(None).unwrap().is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_corrupted_v1_one_second_course_preserves_notes_and_repairs_transactionally() {
        let dir = test_app_dir("v1_repair");
        let vault_dir = dir.join("vault");
        let db_path = dir.join("me_learning.db");
        fs::create_dir_all(&vault_dir).unwrap();

        // Seed an exact Phase 03.1 v1 SQLCipher DB with the broken 1s e5ExoaAJtxc course + fake completion + user note
        let key = vault_key::ensure_database_key(&vault_dir, &db_path).unwrap();
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(&format!("PRAGMA key = \"{}\";", key.as_sqlcipher_pragma_hex()))
                .unwrap();
            conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
            conn.execute_batch(include_str!("../migrations/0001_learning_foundation.sql"))
                .unwrap();
            conn.execute_batch(
                "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at_utc TEXT NOT NULL);
                 INSERT INTO schema_migrations VALUES (1, '0001_learning_foundation', 'epoch-1');",
            )
            .unwrap();
            conn.execute_batch(
                "INSERT INTO courses VALUES ('c_bad', 'Learn AI From Zero in 2027', 'youtube_video', 'yt:video:e5ExoaAJtxc', 'https://www.youtube.com/watch?v=e5ExoaAJtxc', 'Kamran AI Insights', NULL, 'completed', 1, '2026-12-01T10:00:00Z', '2026-12-01T10:01:00Z');
                 INSERT INTO source_videos VALUES ('sv_bad', 'c_bad', 0, 'e5ExoaAJtxc', 'Learn AI From Zero in 2027', 'Kamran AI Insights', 1, NULL, 'available', NULL);
                 INSERT INTO learning_plans VALUES ('p_bad', 'c_bad', 1, 'fixed_duration', 30, '2026-12-01', '2026-12-01', '[1,2,3,4,5]', '19:30', 'UTC', NULL, 1, '2026-12-01T10:00:00Z');
                 INSERT INTO learning_sessions VALUES ('s_bad', 'c_bad', 'p_bad', 1, 'Session 01', 1, '2026-12-01', '2026-12-01T19:30:00Z', '2026-12-01T19:30:01Z', 'UTC', 'completed', '2026-12-01T10:01:00Z', 1, 1, 100, 'not_implemented', 'learn_complete:s_bad');
                 INSERT INTO learning_session_segments VALUES ('seg_bad', 's_bad', 'c_bad', 0, 'sv_bad', 'e5ExoaAJtxc', 'Learn AI', 0, 1, 1, NULL, '{\"kind\":\"video_seconds\",\"videoId\":\"e5ExoaAJtxc\",\"positionSec\":0}');
                 INSERT INTO learning_completions VALUES ('comp_bad', 's_bad', 'c_bad', '2026-12-01T10:01:00Z', 1, 1, 100, 'learn_complete:s_bad', 1, 'pending_progression_persistence');
                 INSERT INTO course_content_refs VALUES ('note_preserve', 'c_bad', 's_bad', 'user_notes', 'Important note', 'Do not lose this user note during repair!', 0, '2026-12-01T10:00:30Z', '2026-12-01T10:00:30Z');",
            )
            .unwrap();
        }

        // Open through LearningStore -> triggers pre_v2 backup + v2 migration + auto repair_required flagging
        let store = LearningStore::new(&dir);
        let courses = store.list_courses(Some("2026-12-08")).unwrap();
        assert_eq!(courses.len(), 1);
        assert_eq!(courses[0].integrity_status, "repair_required");
        assert_eq!(courses[0].metadata_verification_state, "repair_required");
        assert_eq!(courses[0].notes.len(), 1);
        assert!(dir.join("backups").read_dir().unwrap().count() >= 1);

        let overview = store
            .get_today_learning_overview("2026-12-08", &["2026-12-08".into()])
            .unwrap();
        assert_eq!(overview.repair_required_count, 1);

        // Failed invalid repair must roll back atomically leaving repair_required + note intact!
        assert!(store
            .repair_course_with_verified_metadata(RepairCourseInput {
                course_id: "c_bad".into(),
                title: "Learn AI From Zero in 2027".into(),
                short_title: None,
                channel_name: "Kamran AI Insights".into(),
                thumbnail_url: None,
                metadata_verification_state: "provisional".into(),
                metadata_provider: "manual".into(),
                metadata_verified_at_utc: None,
                scheduling_mode: "fixed_duration".into(),
                config_hash: "bad".into(),
                updated_at_utc: "2026-12-08T12:00:00Z".into(),
                videos: vec![],
                plan_id: "p_fail".into(),
                segmentation_mode: "fixed_duration".into(),
                daily_minutes: 30,
                exam_duration_minutes: 15,
                start_date_local: "2026-12-08".into(),
                estimated_completion_date_local: "2026-12-08".into(),
                target_completion_date_local: None,
                selected_weekdays: vec![1, 2, 3, 4, 5],
                preferred_time_local: "19:30".into(),
                timezone_id: "UTC".into(),
                total_duration_sec: 1,
                sessions: vec![],
            })
            .is_err());

        // Real transactional repair to 99112s (56 x 30m sessions)
        let mut sessions = Vec::new();
        for i in 0..56u32 {
            let date: String = Connection::open_in_memory().unwrap().query_row("SELECT date('2026-12-08', ?1)", params![format!("+{i} days")], |r| r.get(0)).unwrap();
            let start = (i as u64) * 1800;
            let end = (start + 1800).min(99112);
            let dur = end - start;
            sessions.push(ScheduledLearningSessionDto {
                id: format!("sess_rep_{i}"),
                session_number: i + 1,
                title: format!("Session {}", i + 1),
                total_duration_sec: dur,
                segments: vec![PlannedSessionSegmentDto {
                    id: format!("seg_rep_{i}"),
                    order_index: 0,
                    source_video_id: "sv_rep".into(),
                    video_id: "e5ExoaAJtxc".into(),
                    video_title: "Learn AI From Zero in 2027".into(),
                    start_sec: start,
                    end_sec: end,
                    duration_sec: dur,
                    chapter_label: None,
                    source_position: serde_json::json!({"kind":"video_seconds","videoId":"e5ExoaAJtxc","positionSec":start}),
                }],
                course_id: "c_bad".into(),
                plan_id: "p_rep".into(),
                scheduled_date_local: date.clone(),
                scheduled_start_utc: format!("{date}T19:30:00Z"),
                scheduled_end_utc: format!("{date}T20:00:00Z"),
                reserved_end_utc: Some(format!("{date}T20:15:00Z")),
                exam_duration_sec: 900,
                timezone_id: "UTC".into(),
                state: if i == 0 { "ready".into() } else { "upcoming".into() },
                session_mode: "adaptive_daily".into(),
                cursor_start_sec: start,
                cursor_start_video_index: 0,
                target_quota_sec: dur,
                unique_covered_sec: 0,
                skipped_sec: 0,
                completed_at_utc: None,
                actual_elapsed_sec: 0,
                verified_coverage_sec: 0,
                coverage_percent: 0,
                assessment_status: "pending".into(),
                xp_pending_event_id: None,
            });
        }

        let repaired = store
            .repair_course_with_verified_metadata(RepairCourseInput {
                course_id: "c_bad".into(),
                title: "Learn AI From Zero in 2027".into(),
                short_title: Some("AI from Zero".into()),
                channel_name: "Kamran AI Insights".into(),
                thumbnail_url: None,
                metadata_verification_state: "verified".into(),
                metadata_provider: "youtube_player".into(),
                metadata_verified_at_utc: Some("2026-12-08T12:05:00Z".into()),
                scheduling_mode: "fixed_duration".into(),
                config_hash: "cfg_repaired".into(),
                updated_at_utc: "2026-12-08T12:05:00Z".into(),
                videos: vec![SourceVideoDto {
                    id: "sv_rep".into(),
                    order_index: 0,
                    video_id: "e5ExoaAJtxc".into(),
                    title: "Learn AI From Zero in 2027".into(),
                    channel_name: Some("Kamran AI Insights".into()),
                    duration_sec: 99112,
                    thumbnail_url: None,
                    availability: "available".into(),
                    duration_source: "youtube_player".into(),
                    is_live_or_unbounded: false,
                    chapters: None,
                }],
                plan_id: "p_rep".into(),
                segmentation_mode: "fixed_duration".into(),
                daily_minutes: 30,
                exam_duration_minutes: 15,
                start_date_local: "2026-12-08".into(),
                estimated_completion_date_local: "2027-02-01".into(),
                target_completion_date_local: None,
                selected_weekdays: vec![0, 1, 2, 3, 4, 5, 6],
                preferred_time_local: "19:30".into(),
                timezone_id: "UTC".into(),
                total_duration_sec: 99112,
                sessions,
            })
            .unwrap();

        assert_eq!(repaired.integrity_status, "ok");
        assert_eq!(repaired.status, "active");
        assert_eq!(repaired.total_duration_sec, 99112);
        assert_eq!(repaired.sessions.len(), 56);
        assert_eq!(repaired.notes.len(), 1);
        assert_eq!(repaired.notes[0].id, "note_preserve");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn blocks_sub_minute_xp_inflation_and_provisional_draft_completion() {
        let dir = test_app_dir("sub_min_xp");
        let store = LearningStore::new(&dir);

        // Sub-60s verified clip completes strictly at 100% coverage with 0 xp_eligible_minutes
        let mut short = sample_course_input();
        short.id = "c_short".into();
        short.plan_id = "plan_short".into();
        short.normalized_source_key = "yt:video:short000001".into();
        short.total_duration_sec = 45;
        short.videos[0].id = "sv_short".into();
        short.videos[0].video_id = "short000001".into();
        short.videos[0].duration_sec = 45;
        short.sessions[0].id = "s_short".into();
        short.sessions[0].course_id = "c_short".into();
        short.sessions[0].plan_id = "plan_short".into();
        short.sessions[0].total_duration_sec = 45;
        short.sessions[0].segments[0].id = "seg_short".into();
        short.sessions[0].segments[0].source_video_id = "sv_short".into();
        short.sessions[0].segments[0].end_sec = 45;
        short.sessions[0].segments[0].duration_sec = 45;
        store.create_course_with_plan_inner(short, false).unwrap();

        for s in [0.0, 15.0, 30.0] {
            store
                .record_watched_interval(RecordWatchTickInput {
                    session_id: "s_short".into(),
                    segment_id: "seg_short".into(),
                    start_sec: s,
                    end_sec: s + 15.0,
                    add_elapsed_sec: 15.0,
                    recorded_at_utc: "2026-12-08T10:10:00Z".into(),
                })
                .unwrap();
        }
        let outcome = store
            .complete_learning_session(CompleteSessionInput {
                session_id: "s_short".into(),
                course_id: "c_short".into(),
                completed_at_utc: "2026-12-08T10:11:00Z".into(),
            })
            .unwrap();
        assert_eq!(outcome.xp_eligible_minutes, 0);

        // Provisional draft cannot be marked complete until verified
        let mut draft = sample_course_input();
        draft.id = "c_draft".into();
        draft.plan_id = "plan_draft".into();
        draft.normalized_source_key = "yt:video:draft000001".into();
        draft.metadata_verification_state = "provisional".into();
        draft.metadata_provider = "manual".into();
        draft.videos[0].id = "sv_draft".into();
        draft.sessions[0].id = "s_draft".into();
        draft.sessions[0].course_id = "c_draft".into();
        draft.sessions[0].plan_id = "plan_draft".into();
        draft.sessions[0].segments[0].id = "seg_draft".into();
        draft.sessions[0].segments[0].source_video_id = "sv_draft".into();
        let created_draft = store.create_course_with_plan_inner(draft, false).unwrap();
        assert_eq!(created_draft.integrity_status, "unverified_draft");
        assert!(store
            .record_watched_interval(RecordWatchTickInput {
                session_id: "s_draft".into(),
                segment_id: "seg_draft".into(),
                start_sec: 0.0,
                end_sec: 10.0,
                add_elapsed_sec: 10.0,
                recorded_at_utc: "2026-12-08T10:12:00Z".into(),
            })
            .is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_phase0311_v2_encrypted_vault_to_v3_without_data_loss() {
        let dir = test_app_dir("v2_to_v3");
        fs::create_dir_all(&dir).unwrap();
        let vault_dir = dir.join("vault");
        let db_path = dir.join("me_learning.db");
        let key = crate::vault_key::ensure_database_key(&vault_dir, &db_path).unwrap();

        // Simulate existing Phase 03.1.1 v2 encrypted vault prior to 0003 migration
        {
            let conn = Connection::open(&db_path).unwrap();
            let pragma_key = format!("PRAGMA key = \"{}\";", key.as_sqlcipher_pragma_hex());
            conn.execute_batch(&pragma_key).unwrap();
            conn.execute_batch(include_str!("../migrations/0001_learning_foundation.sql"))
                .unwrap();
            conn.execute_batch(include_str!("../migrations/0002_learning_integrity_and_repair.sql"))
                .unwrap();
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS schema_migrations (
                    version INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    applied_at_utc TEXT NOT NULL
                 );
                 INSERT INTO schema_migrations VALUES (1, '0001_learning_foundation', 'epoch-1');
                 INSERT INTO schema_migrations VALUES (2, '0002_learning_integrity_and_repair', 'epoch-2');",
            )
            .unwrap();

            conn.execute_batch(
                "INSERT INTO courses (id, title, source_kind, normalized_source_key, canonical_url, channel_name, status, total_duration_sec, created_at_utc, updated_at_utc, metadata_verification_state, metadata_provider, integrity_status, scheduling_mode, policy_version, plan_version)
                 VALUES ('c_v2', 'Legacy Python Course', 'youtube_video', 'yt:video:legacy00001', 'https://www.youtube.com/watch?v=legacy00001', 'Chan', 'active', 3600, '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z', 'verified', 'youtube_player', 'ok', 'fixed_duration', '2026.03.1.1', 1);
                 INSERT INTO source_videos (id, course_id, order_index, video_id, title, duration_sec, availability, duration_source)
                 VALUES ('sv_v2', 'c_v2', 0, 'legacy00001', 'Legacy Python Course', 3600, 'available', 'youtube_player');
                 INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, is_active, created_at_utc, scheduling_mode, config_hash)
                 VALUES ('p_v2', 'c_v2', 1, 'fixed_duration', 30, '2026-12-01', '2026-12-02', '[1,2,3,4,5]', '19:30', 'UTC', 1, '2026-12-01T10:00:00Z', 'fixed_duration', 'cfg_v2');
                 INSERT INTO learning_sessions (id, course_id, plan_id, session_number, title, total_duration_sec, scheduled_date_local, scheduled_start_utc, scheduled_end_utc, timezone_id, state, completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent, assessment_status, xp_pending_event_id)
                 VALUES ('s_v2_done', 'c_v2', 'p_v2', 1, 'Session 01', 1800, '2026-12-01', '2026-12-01T19:30:00Z', '2026-12-01T20:00:00Z', 'UTC', 'completed', '2026-12-01T20:00:00Z', 1800, 1800, 100, 'not_implemented', 'learn_complete:s_v2_done'),
                        ('s_v2_next', 'c_v2', 'p_v2', 2, 'Session 02', 1800, '2026-12-02', '2026-12-02T19:30:00Z', '2026-12-02T20:00:00Z', 'UTC', 'ready', NULL, 120, 120, 7, 'pending', NULL);
                 INSERT INTO learning_session_segments (id, session_id, course_id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, source_position_json)
                 VALUES ('seg_v2_1', 's_v2_done', 'c_v2', 0, 'sv_v2', 'legacy00001', 'Legacy Python', 0, 1800, 1800, '{}'),
                        ('seg_v2_2', 's_v2_next', 'c_v2', 0, 'sv_v2', 'legacy00001', 'Legacy Python', 1800, 3600, 1800, '{}');
                 INSERT INTO playback_checkpoints (session_id, course_id, segment_id, video_id, position_sec, playback_rate, furthest_reached_sec, last_player_state, write_seq, updated_at_utc)
                 VALUES ('s_v2_next', 'c_v2', 'seg_v2_2', 'legacy00001', 1920.0, 1.0, 1920.0, 2, 5, '2026-12-02T19:32:00Z');
                 INSERT INTO course_content_refs (id, course_id, session_id, ref_type, title, body, timestamp_sec, created_at_utc, updated_at_utc)
                 VALUES ('note_v2', 'c_v2', 's_v2_done', 'user_notes', 'Async Note', 'Remember futures', 420, '2026-12-01T19:40:00Z', '2026-12-01T19:40:00Z');",
            )
            .unwrap();
        }

        // Now open through LearningStore (triggers pre_v3 backup + v3 rebuild migration)
        let store = LearningStore::new(&dir);
        let agg = store.get_course_aggregate("c_v2", Some("2026-12-02")).unwrap();
        assert_eq!(agg.integrity_status, "ok");
        assert_eq!(agg.sessions.len(), 2);
        assert_eq!(agg.sessions[0].state, "completed");
        assert_eq!(agg.sessions[0].session_mode, "fixed_legacy");
        assert_eq!(agg.sessions[0].exam_duration_sec, 0);
        assert_eq!(agg.sessions[1].state, "ready");
        assert_eq!(agg.checkpoints["s_v2_next"].position_sec, 1920.0);
        assert_eq!(agg.notes.len(), 1);
        assert_eq!(agg.notes[0].title, "Async Note");

        // Verify encrypted pre-migration backup exists and all forward migrations completed cleanly
        let backups: Vec<_> = fs::read_dir(dir.join("backups")).unwrap().collect();
        assert!(!backups.is_empty());
        drop(store);
        let verify_conn = Connection::open(&db_path).unwrap();
        let pragma_key = format!("PRAGMA key = \"{}\";", key.as_sqlcipher_pragma_hex());
        verify_conn.execute_batch(&pragma_key).unwrap();
        let max_ver: i64 = verify_conn
            .query_row("SELECT MAX(version) FROM schema_migrations;", [], |r| r.get(0))
            .unwrap();
        assert_eq!(max_ver, crate::migrations::MIGRATIONS.last().unwrap().version);
        let cat_count: i64 = verify_conn
            .query_row("SELECT COUNT(*) FROM link_categories;", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cat_count, 5);
        drop(verify_conn);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn enforces_600s_daily_skip_budget_extends_adaptive_boundary_and_blocks_cheat_completion() {
        let dir = test_app_dir("skip_adaptive");
        let store = LearningStore::new(&dir);

        let mut input = sample_course_input();
        input.id = "c_adapt".into();
        input.plan_id = "p_adapt".into();
        input.normalized_source_key = "yt:video:adapt000001".into();
        input.total_duration_sec = 7200;
        input.daily_minutes = 30;
        input.videos[0].id = "sv_adapt".into();
        input.videos[0].duration_sec = 7200;
        input.sessions[0].id = "s_adapt".into();
        input.sessions[0].course_id = "c_adapt".into();
        input.sessions[0].plan_id = "p_adapt".into();
        input.sessions[0].total_duration_sec = 1800;
        input.sessions[0].target_quota_sec = 1800;
        input.sessions[0].segments[0].id = "seg_adapt".into();
        input.sessions[0].segments[0].source_video_id = "sv_adapt".into();
        input.sessions[0].segments[0].end_sec = 1800;
        input.sessions[0].segments[0].duration_sec = 1800;
        // Include remaining segment coverage validation
        input.sessions.push(ScheduledLearningSessionDto {
            id: "s_adapt_2".into(),
            session_number: 2,
            title: "Session 02".into(),
            total_duration_sec: 5400,
            segments: vec![PlannedSessionSegmentDto {
                id: "seg_adapt_2".into(),
                order_index: 0,
                source_video_id: "sv_adapt".into(),
                video_id: "M7lc1UVf-VE".into(),
                video_title: "Rust Async Internals".into(),
                start_sec: 1800,
                end_sec: 7200,
                duration_sec: 5400,
                chapter_label: None,
                source_position: serde_json::json!({"kind":"video_seconds","videoId":"M7lc1UVf-VE","positionSec":1800}),
            }],
            course_id: "c_adapt".into(),
            plan_id: "p_adapt".into(),
            scheduled_date_local: "2026-12-09".into(),
            scheduled_start_utc: "2026-12-09T19:30:00Z".into(),
            scheduled_end_utc: "2026-12-09T21:00:00Z".into(),
            reserved_end_utc: Some("2026-12-09T21:15:00Z".into()),
            exam_duration_sec: 900,
            timezone_id: "UTC".into(),
            state: "upcoming".into(),
            session_mode: "adaptive_daily".into(),
            cursor_start_sec: 1800,
            cursor_start_video_index: 0,
            target_quota_sec: 5400,
            unique_covered_sec: 0,
            skipped_sec: 0,
            completed_at_utc: None,
            actual_elapsed_sec: 0,
            verified_coverage_sec: 0,
            coverage_percent: 0,
            assessment_status: "pending".into(),
            xp_pending_event_id: None,
        });
        store.create_course_with_plan(input).unwrap();

        // Accept 300s intentional skip [0..300]
        let sk1 = store
            .accept_intentional_skip(AcceptIntentionalSkipInput {
                skip_id: "sk_1".into(),
                course_id: "c_adapt".into(),
                session_id: "s_adapt".into(),
                segment_id: "seg_adapt".into(),
                source_video_id: "sv_adapt".into(),
                video_id: "M7lc1UVf-VE".into(),
                civil_date_local: "2026-12-08".into(),
                timezone_id: "UTC".into(),
                from_sec: 0.0,
                to_sec: 300.0,
                reason: "explicit_skip_control".into(),
                now_utc: "2026-12-08T19:31:00Z".into(),
            })
            .unwrap();
        assert!(sk1.accepted);
        assert_eq!(sk1.net_skipped_sec, 300);
        assert_eq!(sk1.budget.remaining_sec, 300);
        // Boundary must have extended to 2100s!
        assert_eq!(sk1.adaptive_extended_end_sec, 2100);
        // Skipped time MUST NOT count as unique coverage!
        assert_eq!(sk1.summary.unique_covered_sec, 0);
        assert!(!sk1.summary.eligible_for_completion);

        // Excess native seek (400s when 300s left) MUST reject & snap back
        let sk_deny = store
            .accept_intentional_skip(AcceptIntentionalSkipInput {
                skip_id: "sk_2".into(),
                course_id: "c_adapt".into(),
                session_id: "s_adapt".into(),
                segment_id: "seg_adapt".into(),
                source_video_id: "sv_adapt".into(),
                video_id: "M7lc1UVf-VE".into(),
                civil_date_local: "2026-12-08".into(),
                timezone_id: "UTC".into(),
                from_sec: 500.0,
                to_sec: 900.0,
                reason: "native_seek_forward".into(),
                now_utc: "2026-12-08T19:35:00Z".into(),
            })
            .unwrap();
        assert!(!sk_deny.accepted);
        assert!(sk_deny.should_snap_back);
        assert_eq!(sk_deny.snap_back_sec, 500.0);
        assert_eq!(sk_deny.budget.remaining_sec, 300);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn enforces_minimum_30_minute_ordinary_commitment_and_upgrades_legacy_735_session_plan() {
        let dir = test_app_dir("min30_upgrade");
        let store = LearningStore::new(&dir);

        // Public create_course_with_plan MUST reject < 30m ordinary commitments (including 2m and 15m)
        for bad_min in [2u32, 15, 29] {
            let mut rejected = sample_course_input();
            rejected.id = format!("c_bad_{bad_min}");
            rejected.plan_id = format!("p_bad_{bad_min}");
            rejected.normalized_source_key = format!("yt:video:bad_{bad_min:05}");
            rejected.daily_minutes = bad_min;
            assert!(
                store.create_course_with_plan(rejected).is_err(),
                "expected < 30m commitment ({bad_min}m) to be rejected"
            );
        }

        // Build realistic 735-session legacy 2m/day CS50-length course (24h 30m = 88,200s) via internal legacy fixture
        let total_sec = 735u64 * 120u64;
        let mut legacy = sample_course_input();
        legacy.id = "c_legacy_cs50".into();
        legacy.title = "CS50 (2026) – Full Computer Science University Course".into();
        legacy.short_title = None;
        legacy.plan_id = "p_legacy_cs50".into();
        legacy.normalized_source_key = "yt:video:cs50legacy01".into();
        legacy.total_duration_sec = total_sec;
        legacy.daily_minutes = 2;
        legacy.videos[0].id = "sv_cs50".into();
        legacy.videos[0].video_id = "cs50legacy01".into();
        legacy.videos[0].title = legacy.title.clone();
        legacy.videos[0].duration_sec = total_sec;
        let calendar = Connection::open_in_memory().unwrap();
        legacy.sessions = (0..735u64)
            .map(|idx| {
                let date: String = calendar.query_row("SELECT date('2026-12-08', ?1)", params![format!("+{idx} days")], |r| r.get(0)).unwrap();
                let s_num = (idx + 1) as u32;
                let st = idx * 120;
                let en = st + 120;
                let sid = format!("s_leg_{s_num}");
                ScheduledLearningSessionDto {
                    id: sid.clone(),
                    session_number: s_num,
                    title: format!("Session {s_num:03}"),
                    total_duration_sec: 120,
                    segments: vec![PlannedSessionSegmentDto {
                        id: format!("seg_leg_{s_num}"),
                        order_index: 0,
                        source_video_id: "sv_cs50".into(),
                        video_id: "cs50legacy01".into(),
                        video_title: legacy.title.clone(),
                        start_sec: st,
                        end_sec: en,
                        duration_sec: 120,
                        chapter_label: None,
                        source_position: serde_json::json!({"kind":"video_seconds","videoId":"cs50legacy01","positionSec":st}),
                    }],
                    course_id: "c_legacy_cs50".into(),
                    plan_id: "p_legacy_cs50".into(),
                    scheduled_date_local: date.clone(),
                    scheduled_start_utc: format!("{date}T19:30:00Z"),
                    scheduled_end_utc: format!("{date}T19:32:00Z"),
                    reserved_end_utc: Some(format!("{date}T19:47:00Z")),
                    exam_duration_sec: 900,
                    timezone_id: "UTC".into(),
                    state: if idx == 0 { "completed" } else if idx == 1 { "ready" } else { "upcoming" }.into(),
                    session_mode: "adaptive_daily".into(),
                    cursor_start_sec: st,
                    cursor_start_video_index: 0,
                    target_quota_sec: 120,
                    unique_covered_sec: if idx == 0 { 120 } else { 0 },
                    skipped_sec: 0,
                    completed_at_utc: if idx == 0 { Some("2026-12-08T19:35:00Z".into()) } else { None },
                    actual_elapsed_sec: if idx == 0 { 120 } else { 0 },
                    verified_coverage_sec: if idx == 0 { 120 } else { 0 },
                    coverage_percent: if idx == 0 { 100 } else { 0 },
                    assessment_status: if idx == 0 { "passed" } else { "pending" }.into(),
                    xp_pending_event_id: None,
                }
            })
            .collect();

        store.create_course_with_plan_inner(legacy, false).unwrap();

        let preview = store
            .preview_legacy_short_plan_upgrade("c_legacy_cs50", "2026-12-08")
            .unwrap();
        assert_eq!(preview.current_daily_minutes, 2);
        assert_eq!(preview.proposed_daily_minutes, 30);
        assert_eq!(preview.completed_sessions_preserved, 1);
        assert_eq!(preview.remaining_source_sec, total_sec - 120);
        // 88,080s / 1800s = 49 sessions
        assert_eq!(preview.estimated_remaining_sessions, 49);

        let upgraded = store
            .apply_legacy_short_plan_upgrade(
                "c_legacy_cs50",
                "2026-12-08",
                Some("20:00".into()),
                "2026-12-08T19:40:00Z",
            )
            .unwrap();
        assert_eq!(upgraded.daily_target_minutes, 30);
        assert_eq!(upgraded.preferred_start_time_local, "20:00");
        assert_eq!(upgraded.short_title.as_deref(), Some("CS50 — Computer Science"));
        assert_eq!(upgraded.sessions.len(), 50);
        assert_eq!(upgraded.sessions[0].state, "completed");
        assert_eq!(upgraded.sessions[1].total_duration_sec, 1800);
        assert_eq!(upgraded.sessions[1].segments[0].start_sec, 120);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn recovers_boundary_deadlock_and_live_shifts_future_sessions_on_skip() {
        let dir = test_app_dir("boundary_live_shift");
        let store = LearningStore::new(&dir);

        // Part 1: Boundary deadlock recovery at 115s / 120s
        let mut s1 = sample_course_input();
        s1.id = "c_bound".into();
        s1.plan_id = "p_bound".into();
        s1.normalized_source_key = "yt:video:bound00001".into();
        store.create_course_with_plan_inner(s1, false).unwrap();

        let mut t = 0.0f64;
        while t < 115.0 {
            let next_t = (t + 10.0).min(115.0);
            store
                .record_watched_interval(RecordWatchTickInput {
                    session_id: "sess_1".into(),
                    segment_id: "seg_1".into(),
                    start_sec: t,
                    end_sec: next_t,
                    add_elapsed_sec: next_t - t,
                    recorded_at_utc: "2026-12-08T19:00:00Z".into(),
                })
                .unwrap();
            t = next_t;
        }

        let rec = store
            .recover_session_boundary_gap("c_bound", "sess_1", "2026-12-08T19:01:00Z")
            .unwrap();
        assert_eq!(rec.mode, "seek_internal_gap");
        assert_eq!(rec.missing_sec, 5);
        // Must seek BEFORE 115s pre-roll (never 119s which immediately pauses at boundary!)
        assert!(rec.resume_target_sec <= 114.0 && rec.resume_target_sec >= 112.0);

        // Cover remaining 5s -> recover promotes cleanly to content_complete
        store
            .record_watched_interval(RecordWatchTickInput {
                session_id: "sess_1".into(),
                segment_id: "seg_1".into(),
                start_sec: 113.0,
                end_sec: 120.0,
                add_elapsed_sec: 7.0,
                recorded_at_utc: "2026-12-08T19:01:30Z".into(),
            })
            .unwrap();
        let rec_done = store
            .recover_session_boundary_gap("c_bound", "sess_1", "2026-12-08T19:02:00Z")
            .unwrap();
        assert_eq!(rec_done.mode, "eligible_for_content_complete");
        let bound_agg = store.get_course_aggregate("c_bound", Some("2026-12-08")).unwrap();
        assert_eq!(bound_agg.sessions[0].state, "content_complete");
        // The next independent test scenario uses the same calendar slot.
        store.update_course_meta_or_status("c_bound", None, None, Some("paused"), "2026-12-08T19:02:00Z").unwrap();

        // Part 2: 300s skip updates active title AND immediately shifts Session 2 range!
        let mut adapt = sample_course_input();
        adapt.id = "c_live_shift".into();
        adapt.plan_id = "p_live_shift".into();
        adapt.normalized_source_key = "yt:video:liveshift1".into();
        adapt.total_duration_sec = 5400;
        adapt.daily_minutes = 30;
        adapt.videos[0].id = "sv_ls".into();
        adapt.videos[0].duration_sec = 5400;
        adapt.sessions[0].id = "s_ls_1".into();
        adapt.sessions[0].course_id = "c_live_shift".into();
        adapt.sessions[0].plan_id = "p_live_shift".into();
        adapt.sessions[0].total_duration_sec = 1800;
        adapt.sessions[0].scheduled_end_utc = "2026-12-08T20:00:00Z".into();
        adapt.sessions[0].reserved_end_utc = Some("2026-12-08T20:15:00Z".into());
        adapt.sessions[0].target_quota_sec = 1800;
        adapt.sessions[0].segments[0].id = "seg_ls_1".into();
        adapt.sessions[0].segments[0].source_video_id = "sv_ls".into();
        adapt.sessions[0].segments[0].end_sec = 1800;
        adapt.sessions[0].segments[0].duration_sec = 1800;
        adapt.sessions.push(ScheduledLearningSessionDto {
            id: "s_ls_2".into(),
            session_number: 2,
            title: "Session 02: 00:30:00–01:00:00".into(),
            total_duration_sec: 1800,
            segments: vec![PlannedSessionSegmentDto {
                id: "seg_ls_2".into(),
                order_index: 0,
                source_video_id: "sv_ls".into(),
                video_id: "M7lc1UVf-VE".into(),
                video_title: "Rust Async Internals".into(),
                start_sec: 1800,
                end_sec: 3600,
                duration_sec: 1800,
                chapter_label: None,
                source_position: serde_json::json!({"kind":"video_seconds","videoId":"M7lc1UVf-VE","positionSec":1800}),
            }],
            course_id: "c_live_shift".into(),
            plan_id: "p_live_shift".into(),
            scheduled_date_local: "2026-12-09".into(),
            scheduled_start_utc: "2026-12-09T19:30:00Z".into(),
            scheduled_end_utc: "2026-12-09T20:00:00Z".into(),
            reserved_end_utc: Some("2026-12-09T20:15:00Z".into()),
            exam_duration_sec: 900,
            timezone_id: "UTC".into(),
            state: "upcoming".into(),
            session_mode: "adaptive_daily".into(),
            cursor_start_sec: 1800,
            cursor_start_video_index: 0,
            target_quota_sec: 1800,
            unique_covered_sec: 0,
            skipped_sec: 0,
            completed_at_utc: None,
            actual_elapsed_sec: 0,
            verified_coverage_sec: 0,
            coverage_percent: 0,
            assessment_status: "pending".into(),
            xp_pending_event_id: None,
        });
        adapt.sessions.push(ScheduledLearningSessionDto {
            id: "s_ls_3".into(),
            session_number: 3,
            title: "Session 03: 01:00:00–01:30:00".into(),
            total_duration_sec: 1800,
            segments: vec![PlannedSessionSegmentDto {
                id: "seg_ls_3".into(),
                order_index: 0,
                source_video_id: "sv_ls".into(),
                video_id: "M7lc1UVf-VE".into(),
                video_title: "Rust Async Internals".into(),
                start_sec: 3600,
                end_sec: 5400,
                duration_sec: 1800,
                chapter_label: None,
                source_position: serde_json::json!({"kind":"video_seconds","videoId":"M7lc1UVf-VE","positionSec":3600}),
            }],
            course_id: "c_live_shift".into(),
            plan_id: "p_live_shift".into(),
            scheduled_date_local: "2026-12-10".into(),
            scheduled_start_utc: "2026-12-10T19:30:00Z".into(),
            scheduled_end_utc: "2026-12-10T20:00:00Z".into(),
            reserved_end_utc: Some("2026-12-10T20:15:00Z".into()),
            exam_duration_sec: 900,
            timezone_id: "UTC".into(),
            state: "upcoming".into(),
            session_mode: "adaptive_daily".into(),
            cursor_start_sec: 3600,
            cursor_start_video_index: 0,
            target_quota_sec: 1800,
            unique_covered_sec: 0,
            skipped_sec: 0,
            completed_at_utc: None,
            actual_elapsed_sec: 0,
            verified_coverage_sec: 0,
            coverage_percent: 0,
            assessment_status: "pending".into(),
            xp_pending_event_id: None,
        });
        store.create_course_with_plan(adapt).unwrap();

        store
            .accept_intentional_skip(AcceptIntentionalSkipInput {
                skip_id: "sk_ls".into(),
                course_id: "c_live_shift".into(),
                session_id: "s_ls_1".into(),
                segment_id: "seg_ls_1".into(),
                source_video_id: "sv_ls".into(),
                video_id: "M7lc1UVf-VE".into(),
                civil_date_local: "2026-12-08".into(),
                timezone_id: "UTC".into(),
                from_sec: 0.0,
                to_sec: 300.0,
                reason: "explicit_skip_control".into(),
                now_utc: "2026-12-08T19:31:00Z".into(),
            })
            .unwrap();

        let agg = store.get_course_aggregate("c_live_shift", Some("2026-12-08")).unwrap();
        assert_eq!(agg.sessions[0].title, "Session 01: 00:00:00–00:35:00");
        assert_eq!(agg.sessions[1].segments[0].start_sec, 2100);
        assert_eq!(agg.sessions[1].segments[0].end_sec, 3900);
        assert_eq!(agg.sessions[1].title, "Session 02: 00:35:00–01:05:00");
        assert_eq!(agg.sessions[2].segments[0].start_sec, 3900);
        assert_eq!(agg.sessions[2].segments[0].end_sec, 5400);
        assert_eq!(agg.sessions[2].title, "Session 03: 01:05:00–01:30:00");

        let _ = fs::remove_dir_all(&dir);
    }
}
