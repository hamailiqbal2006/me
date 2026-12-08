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
    "2026.03.1.1".to_string()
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
    pub timezone_id: String,
    pub state: String,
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
pub struct LearningCourseAggregateDto {
    pub id: String,
    pub title: String,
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayScheduledSessionSummaryDto {
    pub course_id: String,
    pub course_title: String,
    pub session_id: String,
    pub session_number: u32,
    pub total_sessions: u32,
    pub session_title: String,
    pub scheduled_start_utc: String,
    pub scheduled_end_utc: String,
    pub duration_minutes: u32,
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
    pub today_sessions: Vec<TodayScheduledSessionSummaryDto>,
    pub stats: LearningStatsSummaryDto,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCourseInput {
    pub id: String,
    pub title: String,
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
    pub missing_sec: u64,
    pub allowed_missing_sec: u64,
    pub coverage_percent: u32,
    pub eligible_for_completion: bool,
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
    lock: Mutex<()>,
}

impl LearningStore {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            vault_dir: app_data_dir.join("vault"),
            db_path: app_data_dir.join("me_learning.db"),
            lock: Mutex::new(()),
        }
    }

    fn open_conn(&self) -> Result<Connection, String> {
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

        tx.execute(
            "INSERT INTO courses (
                id, title, source_kind, normalized_source_key, canonical_url, channel_name, thumbnail_url,
                status, total_duration_sec, created_at_utc, updated_at_utc,
                metadata_verification_state, metadata_provider, metadata_verified_at_utc,
                integrity_status, integrity_reason, scheduling_mode, policy_version, plan_version
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?11, ?12, ?13, ?14, NULL, ?15, ?16, 1)",
            params![
                input.id,
                input.title.trim(),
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
                input.policy_version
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
            "INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local, is_active, created_at_utc, scheduling_mode, config_hash)
             VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11, ?12, ?13)",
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
                input.config_hash
            ],
        )
        .map_err(|e| format!("Failed inserting learning plan: {e}"))?;

        for sess in &input.sessions {
            tx.execute(
                "INSERT INTO learning_sessions (id, course_id, plan_id, session_number, title, total_duration_sec, scheduled_date_local, scheduled_start_utc, scheduled_end_utc, timezone_id, state, completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent, assessment_status, xp_pending_event_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
                params![
                    sess.id,
                    input.id,
                    input.plan_id,
                    sess.session_number as i64,
                    sess.title,
                    sess.total_duration_sec as i64,
                    sess.scheduled_date_local,
                    sess.scheduled_start_utc,
                    sess.scheduled_end_utc,
                    sess.timezone_id,
                    sess.state,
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
                        input.id,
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
            "UPDATE learning_sessions SET verified_coverage_sec = ?1, coverage_percent = ?2 WHERE id = ?3",
            params![
                summary.verified_coverage_sec as i64,
                summary.coverage_percent as i64,
                input.session_id
            ],
        )
        .map_err(|e| format!("Failed updating coverage summary: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Failed committing watched interval: {e}"))?;

        Ok(summary)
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

        tx.execute(
            "UPDATE courses
             SET title = ?1,
                 channel_name = ?2,
                 thumbnail_url = ?3,
                 status = 'active',
                 total_duration_sec = ?4,
                 metadata_verification_state = 'verified',
                 metadata_provider = ?5,
                 metadata_verified_at_utc = ?6,
                 integrity_status = 'ok',
                 integrity_reason = NULL,
                 scheduling_mode = ?7,
                 plan_version = ?8,
                 updated_at_utc = ?9
             WHERE id = ?10",
            params![
                input.title.trim(),
                input.channel_name,
                input.thumbnail_url,
                input.total_duration_sec as i64,
                input.metadata_provider,
                input.metadata_verified_at_utc,
                input.scheduling_mode,
                next_ver,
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
            "INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local, is_active, created_at_utc, scheduling_mode, config_hash)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?14)",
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
                input.config_hash
            ],
        )
        .map_err(|e| e.to_string())?;

        for sess in &input.sessions {
            tx.execute(
                "INSERT INTO learning_sessions (id, course_id, plan_id, session_number, title, total_duration_sec, scheduled_date_local, scheduled_start_utc, scheduled_end_utc, timezone_id, state, completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent, assessment_status, xp_pending_event_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, 0, 0, 0, 'not_implemented', NULL)",
                params![
                    sess.id,
                    input.course_id,
                    input.plan_id,
                    sess.session_number as i64,
                    sess.title,
                    sess.total_duration_sec as i64,
                    sess.scheduled_date_local,
                    sess.scheduled_start_utc,
                    sess.scheduled_end_utc,
                    sess.timezone_id,
                    sess.state
                ],
            )
            .map_err(|e| e.to_string())?;

            for seg in &sess.segments {
                let pos_json = serde_json::to_string(&seg.source_position).map_err(|e| e.to_string())?;
                tx.execute(
                    "INSERT INTO learning_session_segments (id, session_id, course_id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, chapter_label, source_position_json)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                    params![
                        seg.id,
                        sess.id,
                        input.course_id,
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
                .map_err(|e| e.to_string())?;
            }
        }

        tx.commit().map_err(|e| format!("Failed committing repair: {e}"))?;
        load_course_aggregate_conn(&conn, &input.course_id)
    }

    pub fn list_progression_outbox(&self) -> Result<Vec<ProgressionOutboxItemDto>, String> {
        let _guard = self.lock.lock().map_err(|_| "LearningStore lock poisoned")?;
        let conn = self.open_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, course_id, session_id, event_id, xp_eligible_minutes, status, reason, created_at_utc, updated_at_utc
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
                    status: r.get(5)?,
                    reason: r.get(6)?,
                    created_at_utc: r.get(7)?,
                    updated_at_utc: r.get(8)?,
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
            "upcoming" | "ready" | "in_progress" | "missed" | "paused" | "rescheduled"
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
            "INSERT INTO learning_plans (id, course_id, version, segmentation_mode, daily_minutes, start_date_local, estimated_completion_date_local, selected_weekdays_json, preferred_time_local, timezone_id, target_completion_date_local, is_active, created_at_utc, scheduling_mode, config_hash)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?14)",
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
                input.config_hash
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
            tx.execute(
                "INSERT INTO learning_sessions (id, course_id, plan_id, session_number, title, total_duration_sec, scheduled_date_local, scheduled_start_utc, scheduled_end_utc, timezone_id, state, completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent, assessment_status, xp_pending_event_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, 0, 0, 0, 'not_implemented', NULL)",
                params![
                    sess.id,
                    input.course_id,
                    input.plan_id,
                    sess.session_number as i64,
                    sess.title,
                    sess.total_duration_sec as i64,
                    sess.scheduled_date_local,
                    sess.scheduled_start_utc,
                    sess.scheduled_end_utc,
                    sess.timezone_id,
                    sess.state
                ],
            )
            .map_err(|e| e.to_string())?;

            for seg in &sess.segments {
                let pos_json = serde_json::to_string(&seg.source_position).map_err(|e| e.to_string())?;
                tx.execute(
                    "INSERT INTO learning_session_segments (id, session_id, course_id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, chapter_label, source_position_json)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                    params![
                        seg.id,
                        sess.id,
                        input.course_id,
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
                .map_err(|e| e.to_string())?;
            }
        }

        tx.execute(
            "UPDATE courses SET scheduling_mode = ?1, plan_version = ?2, updated_at_utc = ?3 WHERE id = ?4",
            params![input.scheduling_mode, next_ver, input.updated_at_utc, input.course_id],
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

        // Gather today's scheduled sessions across all active courses
        let mut today_stmt = conn
            .prepare(
                "SELECT s.course_id, c.title, s.id, s.session_number,
                        (SELECT COUNT(*) FROM learning_sessions s2 WHERE s2.course_id = s.course_id AND s2.plan_id = s.plan_id),
                        s.title, s.scheduled_start_utc, s.scheduled_end_utc, s.total_duration_sec, s.state
                 FROM learning_sessions s
                 JOIN courses c ON c.id = s.course_id
                 WHERE c.status = 'active' AND c.integrity_status = 'ok'
                   AND (s.scheduled_date_local = ?1 OR s.state IN ('in_progress', 'ready'))
                 ORDER BY CASE s.state WHEN 'in_progress' THEN 0 WHEN 'ready' THEN 1 WHEN 'upcoming' THEN 2 WHEN 'missed' THEN 3 ELSE 4 END,
                          s.scheduled_date_local ASC, s.session_number ASC",
            )
            .map_err(|e| e.to_string())?;

        let today_sessions: Vec<TodayScheduledSessionSummaryDto> = today_stmt
            .query_map(params![today_local_date], |r| {
                let dur_sec = r.get::<_, i64>(8)?.max(60) as u64;
                Ok(TodayScheduledSessionSummaryDto {
                    course_id: r.get(0)?,
                    course_title: r.get(1)?,
                    session_id: r.get(2)?,
                    session_number: r.get::<_, i64>(3)? as u32,
                    total_sessions: r.get::<_, i64>(4)? as u32,
                    session_title: r.get(5)?,
                    scheduled_start_utc: r.get(6)?,
                    scheduled_end_utc: r.get(7)?,
                    duration_minutes: ((dur_sec + 59) / 60) as u32,
                    state: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        // Pick hero next session cleanly
        let next_pick: Option<(
            String,
            String,
            Option<String>,
            String,
            String,
            u32,
            u32,
            String,
            u64,
            u64,
        )> = conn
            .query_row(
                "SELECT c.id, c.title, c.thumbnail_url, s.id, s.title, s.session_number,
                        (SELECT COUNT(*) FROM learning_sessions s2 WHERE s2.course_id = c.id AND s2.plan_id = s.plan_id),
                        s.scheduled_date_local, s.total_duration_sec, s.verified_coverage_sec
                 FROM learning_sessions s
                 JOIN courses c ON c.id = s.course_id
                 WHERE c.status = 'active' AND c.integrity_status = 'ok' AND s.state != 'completed'
                 ORDER BY CASE s.state WHEN 'in_progress' THEN 0 WHEN 'ready' THEN 1 WHEN 'missed' THEN 2 WHEN 'upcoming' THEN 3 ELSE 4 END,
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
                        r.get::<_, i64>(5)? as u32,
                        r.get::<_, i64>(6)? as u32,
                        r.get(7)?,
                        r.get::<_, i64>(8)?.max(0) as u64,
                        r.get::<_, i64>(9)?.max(0) as u64,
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
            c_thumb,
            s_id,
            s_title,
            s_num,
            total_sess,
            sched_date,
            sess_dur,
            sess_cov,
        )) = next_pick
        {
            let preferred_time: String = conn
                .query_row(
                    "SELECT preferred_time_local FROM learning_plans WHERE course_id = ?1 AND is_active = 1 LIMIT 1",
                    params![c_id],
                    |r| r.get(0),
                )
                .unwrap_or_else(|_| "19:30".to_string());

            let resume_pos: Option<f64> = conn
                .query_row(
                    "SELECT position_sec FROM playback_checkpoints WHERE session_id = ?1",
                    params![s_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;

            let notes_count: u32 = conn
                .query_row(
                    "SELECT COUNT(*) FROM course_content_refs WHERE course_id = ?1",
                    params![c_id],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
                .max(0) as u32;

            let course_agg = load_course_aggregate_conn(&conn, &c_id)?;

            Ok(TodayLearningOverviewDto {
                has_active_courses: active_courses_count > 0,
                repair_required_count,
                next_course_id: Some(c_id),
                next_course_title: Some(c_title),
                next_course_thumbnail: c_thumb,
                next_session_id: Some(s_id),
                next_session_title: Some(s_title),
                next_session_number: Some(s_num),
                total_sessions: Some(total_sess),
                scheduled_time_label: Some(preferred_time),
                scheduled_date_local: Some(sched_date),
                remaining_duration_sec: Some(sess_dur.saturating_sub(sess_cov)),
                course_progress_percent: Some(course_agg.completion_percent),
                resume_position_sec: resume_pos,
                notes_count: Some(notes_count),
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
                   AND (ls.total_duration_sec - ls.verified_coverage_sec) > MIN(2, ls.total_duration_sec / 100)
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
                 WHERE s2.course_id = s.course_id AND s2.state IN ('ready', 'in_progress')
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

fn recompute_session_coverage_tx(
    conn: &Connection,
    session_id: &str,
) -> Result<WatchTickPersistedSummary, String> {
    let mut seg_stmt = conn
        .prepare("SELECT id, start_sec, end_sec, duration_sec FROM learning_session_segments WHERE session_id = ?1")
        .map_err(|e| e.to_string())?;
    let segs: Vec<(String, f64, f64, u64)> = seg_stmt
        .query_map(params![session_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)? as f64,
                r.get::<_, i64>(2)? as f64,
                r.get::<_, i64>(3)?.max(1) as u64,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let actual_elapsed_sec: u64 = conn
        .query_row(
            "SELECT actual_elapsed_sec FROM learning_sessions WHERE id = ?1",
            params![session_id],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
        .max(0) as u64;

    let mut total_dur = 0u64;
    let mut total_cov = 0u64;
    let mut all_segs_within_tolerance = !segs.is_empty();

    for (seg_id, s_start, s_end, seg_dur) in segs {
        let mut iv_stmt = conn
            .prepare("SELECT start_sec, end_sec FROM watched_intervals WHERE session_id = ?1 AND segment_id = ?2")
            .map_err(|e| e.to_string())?;
        let raw: Vec<(f64, f64)> = iv_stmt
            .query_map(params![session_id, seg_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let merged = merge_intervals_rust(raw, s_start, s_end);
        let covered_sec: u64 = merged
            .iter()
            .map(|(a, b)| (b - a).max(0.0))
            .sum::<f64>()
            .round() as u64;
        let capped_cov = covered_sec.min(seg_dur);
        let seg_tol = max_allowed_missing_sec(seg_dur);
        let seg_missing = seg_dur.saturating_sub(capped_cov);
        if capped_cov == 0 || seg_missing > seg_tol {
            all_segs_within_tolerance = false;
        }
        total_dur += seg_dur;
        total_cov += capped_cov;
    }

    let allowed_missing_sec = max_allowed_missing_sec(total_dur);
    let missing_sec = total_dur.saturating_sub(total_cov);

    let overall_pct = if total_dur > 0 {
        ((total_cov as f64 / total_dur as f64) * 100.0)
            .round()
            .min(100.0) as u32
    } else {
        0
    };

    Ok(WatchTickPersistedSummary {
        session_id: session_id.to_string(),
        actual_elapsed_sec,
        verified_coverage_sec: total_cov,
        missing_sec,
        allowed_missing_sec,
        coverage_percent: overall_pct,
        eligible_for_completion: all_segs_within_tolerance && missing_sec <= allowed_missing_sec,
    })
}

fn load_course_aggregate_conn(
    conn: &Connection,
    course_id: &str,
) -> Result<LearningCourseAggregateDto, String> {
    let (
        id,
        title,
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
    ): (
        String,
        String,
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
    ) = conn
        .query_row(
            "SELECT id, title, source_kind, normalized_source_key, canonical_url, channel_name, thumbnail_url, status, total_duration_sec, created_at_utc, updated_at_utc,
                    metadata_verification_state, metadata_provider, metadata_verified_at_utc, integrity_status, integrity_reason, scheduling_mode, plan_version, policy_version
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
                    r.get::<_, i64>(8)?.max(0) as u64,
                    r.get(9)?,
                    r.get(10)?,
                    r.get(11)?,
                    r.get(12)?,
                    r.get(13)?,
                    r.get(14)?,
                    r.get(15)?,
                    r.get(16)?,
                    r.get::<_, i64>(17)?.max(1) as u32,
                    r.get(18)?,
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
            "SELECT id, plan_id, session_number, title, total_duration_sec, scheduled_date_local, scheduled_start_utc, scheduled_end_utc, timezone_id, state, completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent, assessment_status, xp_pending_event_id
             FROM learning_sessions WHERE course_id = ?1 ORDER BY session_number ASC",
        )
        .map_err(|e| e.to_string())?;

    let raw_sessions: Vec<(
        String,
        String,
        u32,
        String,
        u64,
        String,
        String,
        String,
        String,
        String,
        Option<String>,
        u64,
        u64,
        u32,
        String,
        Option<String>,
    )> = s_stmt
        .query_map(params![course_id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get::<_, i64>(2)? as u32,
                r.get(3)?,
                r.get::<_, i64>(4)?.max(0) as u64,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
                r.get(9)?,
                r.get(10)?,
                r.get::<_, i64>(11)?.max(0) as u64,
                r.get::<_, i64>(12)?.max(0) as u64,
                r.get::<_, i64>(13)?.clamp(0, 100) as u32,
                r.get(14)?,
                r.get(15)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut sessions = Vec::with_capacity(raw_sessions.len());
    let mut completed_sessions_count = 0u32;
    let mut verified_covered_sec = 0u64;

    for rs in raw_sessions {
        let mut seg_stmt = conn
            .prepare(
                "SELECT id, order_index, source_video_id, video_id, video_title, start_sec, end_sec, duration_sec, chapter_label, source_position_json
                 FROM learning_session_segments WHERE session_id = ?1 ORDER BY order_index ASC",
            )
            .map_err(|e| e.to_string())?;
        let segments: Vec<PlannedSessionSegmentDto> = seg_stmt
            .query_map(params![rs.0], |r| {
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

        if rs.9 == "completed" {
            completed_sessions_count += 1;
        }
        verified_covered_sec += rs.12.min(rs.4);

        sessions.push(ScheduledLearningSessionDto {
            id: rs.0,
            plan_id: rs.1,
            session_number: rs.2,
            title: rs.3,
            total_duration_sec: rs.4,
            segments,
            course_id: course_id.to_string(),
            scheduled_date_local: rs.5,
            scheduled_start_utc: rs.6,
            scheduled_end_utc: rs.7,
            timezone_id: rs.8,
            state: rs.9,
            completed_at_utc: rs.10,
            actual_elapsed_sec: rs.11,
            verified_coverage_sec: rs.12,
            coverage_percent: rs.13,
            assessment_status: rs.14,
            xp_pending_event_id: rs.15,
        });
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

    Ok(LearningCourseAggregateDto {
        id,
        title,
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
    })
}

#[cfg(test)]
mod tests {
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

    fn sample_course_input() -> CreateCourseInput {
        CreateCourseInput {
            id: "course_rust_1".into(),
            title: "Rust Async Internals".into(),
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
                timezone_id: "UTC".into(),
                state: "ready".into(),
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
            .update_course_meta_or_status("course_rust_1", None, Some("archived"), "2026-12-08T10:07:00Z")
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
                timezone_id: "UTC".into(),
                state: if i == 0 { "ready".into() } else { "upcoming".into() },
                completed_at_utc: None,
                actual_elapsed_sec: 0,
                verified_coverage_sec: 0,
                coverage_percent: 0,
                assessment_status: "not_implemented".into(),
                xp_pending_event_id: None,
            });
        }

        let repaired = store
            .repair_course_with_verified_metadata(RepairCourseInput {
                course_id: "c_bad".into(),
                title: "Learn AI From Zero in 2027".into(),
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
}
