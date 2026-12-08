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
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if !matches!(
            input.scheduling_mode.as_str(),
            "fixed_duration" | "target_deadline"
        ) {
            return Err("Invalid scheduling mode.".to_string());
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

        let short_title_opt = input
            .short_title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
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

        tx.execute(
            "UPDATE learning_sessions
             SET state = CASE WHEN state IN ('upcoming', 'ready', 'missed', 'paused') THEN 'in_progress' ELSE state END
             WHERE id = ?1",
            params![input.session_id],
        )
        .map_err(|e| format!("Failed updating session in_progress state: {e}"))?;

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

        tx.execute(
            "INSERT INTO watched_intervals (session_id, segment_id, start_sec, end_sec, recorded_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                input.session_id,
                input.segment_id,
                clamped_start,
                clamped_end,
                input.recorded_at_utc
            ],
        )
        .map_err(|e| format!("Failed inserting watched interval: {e}"))?;

        let add_sec = input.add_elapsed_sec.max(0.0).min(15.0).round() as i64;
        tx.execute(
            "UPDATE learning_sessions SET actual_elapsed_sec = actual_elapsed_sec + ?1 WHERE id = ?2",
            params![add_sec, input.session_id],
        )
        .map_err(|e| format!("Failed incrementing actual_elapsed_sec: {e}"))?;

        let summary = recompute_session_coverage_tx(&tx, &input.session_id)?;
        tx.execute(
            "UPDATE learning_sessions
             SET verified_coverage_sec = ?1,
                 unique_covered_sec = ?2,
                 skipped_sec = ?3,
                 coverage_percent = ?4,
                 state = CASE
                   WHEN ?5 = 1 AND exam_duration_sec > 0 AND state IN ('ready', 'in_progress', 'paused') THEN 'exam_ready'
                   ELSE state
                 END,
                 assessment_status = CASE
                   WHEN ?5 = 1 AND exam_duration_sec > 0 AND assessment_status IN ('pending', 'not_implemented') THEN 'ready'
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
                   WHEN ?5 = 1 AND exam_duration_sec > 0 AND state IN ('ready', 'in_progress', 'paused') THEN 'exam_ready'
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

        let repair_short_title = input
            .short_title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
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
            "upcoming" | "ready" | "in_progress" | "exam_ready" | "exam_active" | "missed" | "paused" | "rescheduled"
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
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        if input.selected_weekdays.is_empty() {
            return Err("Select at least one weekday.".to_string());
        }
        let mut conn = self.open_conn()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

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

        // Delete ONLY uncompleted future sessions cleanly while preserving all completed history
        tx.execute(
            "DELETE FROM learning_sessions WHERE course_id = ?1 AND state != 'completed'",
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

        // Gather today's scheduled sessions across all active courses sorted strictly chronologically
        let mut today_stmt = conn
            .prepare(
                "SELECT s.course_id, c.title, c.short_title, s.id, s.session_number,
                        (SELECT COUNT(*) FROM learning_sessions s2 WHERE s2.course_id = s.course_id AND s2.plan_id = s.plan_id),
                        s.title, s.scheduled_start_utc, s.scheduled_end_utc, s.reserved_end_utc,
                        s.target_quota_sec, s.total_duration_sec, s.exam_duration_sec,
                        s.unique_covered_sec, s.assessment_status, s.state
                 FROM learning_sessions s
                 JOIN courses c ON c.id = s.course_id
                 WHERE c.status = 'active' AND c.integrity_status = 'ok'
                   AND (s.scheduled_date_local = ?1 OR s.state IN ('in_progress', 'ready', 'exam_ready', 'exam_active'))
                 ORDER BY s.scheduled_start_utc ASC, s.session_number ASC",
            )
            .map_err(|e| e.to_string())?;

        let today_sessions: Vec<TodayScheduledSessionSummaryDto> = today_stmt
            .query_map(params![today_local_date], |r| {
                let quota_sec = r.get::<_, i64>(10)?.max(0) as u64;
                let fallback_dur = r.get::<_, i64>(11)?.max(60) as u64;
                let dur_sec = if quota_sec > 0 { quota_sec } else { fallback_dur };
                let exam_sec = r.get::<_, i64>(12)?.max(0) as u64;
                Ok(TodayScheduledSessionSummaryDto {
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
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        // Pick hero next session cleanly (prioritize exam_active/exam_ready -> in_progress -> ready -> missed -> upcoming)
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
                 ORDER BY CASE s.state
                   WHEN 'exam_active' THEN 0
                   WHEN 'exam_ready' THEN 1
                   WHEN 'in_progress' THEN 2
                   WHEN 'ready' THEN 3
                   WHEN 'missed' THEN 4
                   WHEN 'upcoming' THEN 5
                   ELSE 6
                 END,
                 s.scheduled_date_local ASC, s.session_number ASC
                 LIMIT 1",
                [],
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

fn insert_session_with_segments_tx(
    tx: &Connection,
    course_id: &str,
    plan_id: &str,
    sess: &ScheduledLearningSessionDto,
) -> Result<(), String> {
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
    fn full_encrypted_sqlcipher_lifecycle_rollback_and_reopen() {
        let dir = test_app_dir("lifecycle");
        let store = LearningStore::new(&dir);

        // 1. Atomic creation + persistence
        let created = store.create_course_with_plan(sample_course_input()).unwrap();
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
        assert!(store.create_course_with_plan(sample_course_input()).is_err());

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
                scheduled_date_local: "2026-12-08".into(),
                scheduled_start_utc: "2026-12-08T19:30:00Z".into(),
                scheduled_end_utc: "2026-12-08T20:00:00Z".into(),
                reserved_end_utc: Some("2026-12-08T20:15:00Z".into()),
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
        store.create_course_with_plan(short).unwrap();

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
        let created_draft = store.create_course_with_plan(draft).unwrap();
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

        // Verify encrypted pre-migration backup exists
        let backups: Vec<_> = fs::read_dir(dir.join("backups")).unwrap().collect();
        assert!(!backups.is_empty());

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
}
